"""Offline alignment and texture/landmark preparation for Face Lab.

Run once after slicing: py -3.12 -I scripts/prepare-face-poses.py
Uses OpenCV and NumPy already installed locally. No network or model is used.
"""
import json
import math
from pathlib import Path

import cv2 as cv
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
POSE = ROOT / 'assets/poses'
OUTPUT = ROOT / 'reports/face-lab/poses'
MESH = json.loads((ROOT / 'assets/face/face-lab-rig.json').read_text(encoding='utf8'))
BASE = cv.imread(str(ROOT / 'assets/face/face-lab-reference.webp'), cv.IMREAD_GRAYSCALE)
V = np.array(MESH['vertices'], dtype=np.float32)
TRIS = MESH['triangles']
ROWS, COLS = 504, 336
WIDTH, HEIGHT = 896, 1344
PAD = np.array([20, 30], np.float32)
SCALES = np.arange(.240, .502, .010)
# Both temples / outer eye areas and two points on the nasal bridge. Only
# landmarks with a reliable local match contribute to the similarity fit.
STABLE = np.array([[278, 470], [310, 516], [601, 499], [637, 455], [449, 540], [450, 580], [460, 613]], np.float32)
# Mechanical angle assertions in the source do not count as calibration.
TRACK = {
    'brow-inner-up':'brow', 'brow-outer-up':'brow', 'brow-down':'brow',
    **dict.fromkeys(['mouth-open-25','mouth-open-50','mouth-ah','mouth-ee','mouth-oh','mouth-oo','mouth-fv',
                     'mouth-mbp','mouth-smile','mouth-open-smile','mouth-frown','mouth-aside'], 'mouth'),
    **dict.fromkeys(['blink-25','blink-50','blink-75','blink-full','eye-squint'], 'eyes'),
    **dict.fromkeys(['gaze-left','gaze-right','gaze-up','gaze-down','gaze-up-left','gaze-up-right','gaze-down-left','gaze-down-right'], 'eyes'),
}
# These guide amounts are search seeds in BASE pixels, not deformation output.
EYE_HINTS = {
    'blink-25': (0,0,.30), 'blink-50': (0,0,.48), 'blink-75': (0,0,.83), 'blink-full': (0,0,1), 'eye-squint': (0,0,.42),
    'gaze-left': (-26,0,0), 'gaze-right': (27,0,0), 'gaze-up': (0,-18,0), 'gaze-down': (0,16,.38),
    'gaze-up-left': (-21,-15,0), 'gaze-up-right': (21,-15,0), 'gaze-down-left': (-21,11,.36), 'gaze-down-right': (21,11,.36),
}
MOUTH_HINTS = {
    # width ratio, approximate aperture in source pixels, centre x displacement
    'mouth-open-25': (.98,16,0), 'mouth-open-50': (1.02,28,0), 'mouth-ah': (.94,71,0),
    'mouth-ee': (1.27,38,0), 'mouth-oh': (.63,48,0), 'mouth-oo': (.52,17,0), 'mouth-fv': (.94,12,0),
    'mouth-mbp': (.94,0,0), 'mouth-smile': (1.10,0,0), 'mouth-open-smile': (1.24,40,0),
    'mouth-frown': (.94,0,0), 'mouth-aside': (.88,0,12),
}

def points(name):
    return V[MESH['landmarks'][name]]


def highpass(photo):
    img = photo.astype(np.float32)
    return cv.GaussianBlur(img, (0,0), .9) - cv.GaussianBlur(img, (0,0), 5)


def make_templates():
    # Core geometry on skin and the nasal bridge; expression pixels are masked.
    x, y, w, h = 268, 457, 383, 186
    mask = np.zeros((h,w), np.uint8)
    for ax, ay in STABLE:
        cv.ellipse(mask, (int(ax-x), int(ay-y)), (24, 20), 0, 0, 360, 1, -1)
    raw = BASE[y:y+h, x:x+w]
    return [(s, highpass(cv.resize(raw,None,fx=s,fy=s,interpolation=cv.INTER_AREA)),
             cv.resize(mask,None,fx=s,fy=s,interpolation=cv.INTER_NEAREST), np.array([x,y])*s) for s in SCALES]


TEMPLATES = make_templates()


def solve_similarity(source, target, keep):
    a, b = source[keep], target[keep]
    ac, bc = a.mean(axis=0), b.mean(axis=0)
    a0, b0 = a-ac, b-bc
    scale = np.sum(a0*b0) / max(1.e-6, np.sum(a0*a0))
    return scale, bc - ac * scale


def align(tile, is_head, sheet, locked=None):
    hp = highpass(tile)
    h, w = tile.shape
    candidates = []
    for scale, template, mask, origin in TEMPLATES:
        # The eye sheet uses one locked camera crop. Its independent neutral
        # cell gives a useful scale/position prior when closed lids hide eyes.
        if sheet == 5 and not .38 <= scale <= .46: continue
        matched = cv.matchTemplate(hp, template, cv.TM_CCORR_NORMED, mask=mask)
        th, tw = template.shape
        x0 = max(0, round(w*.24-tw*.50)); x1 = min(matched.shape[1], round(w*.78-tw*.50))
        y0 = max(0, round(h*.35-th*.5)); y1 = min(matched.shape[0], round(h*.74-th*.5))
        if sheet == 5:
            x0=max(x0,round(origin[0]-47)); x1=min(x1,round(origin[0]-11))
            y0=max(y0,round(origin[1]-91)); y1=min(y1,round(origin[1]-47))
        view = np.nan_to_num(matched[y0:y1,x0:x1], nan=-1, posinf=-1, neginf=-1)
        if view.size:
            _, score, _, (u,v) = cv.minMaxLoc(view)
            candidates.append((score, scale, np.array([u+x0,v+y0])-origin))
    score, scale, offset = max(candidates, key=lambda x:x[0])
    if locked: scale, offset = locked
    matched, confidence = [], []
    # For an angled pose use only the eye centres and bridge; do NOT straighten it.
    anchors = np.array([points('leftIris')[0],points('rightIris')[0],STABLE[4],STABLE[5]]) if is_head else STABLE
    for x,y in anchors:
        patch = BASE[int(y)-20:int(y)+21,int(x)-20:int(x)+21]
        tpl = highpass(cv.resize(patch,None,fx=scale,fy=scale,interpolation=cv.INTER_AREA))
        ph,pw = tpl.shape
        px,py = (np.array([x,y])*scale+offset).round().astype(int)
        spread = 17 if is_head else 11
        x0=max(0,px-pw//2-spread); y0=max(0,py-ph//2-spread)
        x1=min(w,px+pw//2+spread+1); y1=min(h,py+ph//2+spread+1)
        if y1-y0<ph or x1-x0<pw:
            confidence.append(0.)
            matched.append([px,py])
            continue
        match = cv.matchTemplate(hp[y0:y1,x0:x1], tpl, cv.TM_CCOEFF_NORMED)
        _, quality, _, (u,v) = cv.minMaxLoc(match)
        matched.append([x0+u+(pw-1)*.5,y0+v+(ph-1)*.5]); confidence.append(float(quality))
    target = np.array(matched)
    reliable = np.array(confidence) >= .32
    keep = reliable.copy()
    if not locked and np.count_nonzero(keep) >= 3:
        options = []
        for i in np.flatnonzero(keep):
            for j in np.flatnonzero(keep):
                if j <= i or math.dist(anchors[i],anchors[j]) < 53: continue
                selected = np.array([i,j]); s, off = solve_similarity(anchors,target,selected)
                if not scale*.88 <= s <= scale*1.12: continue
                errors = np.linalg.norm(anchors*s+off-target,axis=1)
                inliers = keep & (errors < 4.5)
                options.append((np.count_nonzero(inliers), -np.minimum(errors[keep], 10).sum(), inliers))
        if options:
            keep = max(options, key=lambda opt: opt[:2])[2]
            if np.count_nonzero(keep) >= 3:
                scale, offset = solve_similarity(anchors,target,keep)
    errors = np.linalg.norm(anchors*scale+offset-target,axis=1)
    error = float(np.sqrt(np.mean(errors[reliable]**2))) if np.any(reliable) else None
    warp = np.array([[scale, 0, offset[0]],[0, scale, offset[1]]],np.float32)
    registered = cv.warpAffine(tile, warp,(WIDTH,HEIGHT),flags=cv.INTER_CUBIC | cv.WARP_INVERSE_MAP)
    valid = cv.warpAffine(np.full_like(tile,255),warp,(WIDTH,HEIGHT),flags=cv.INTER_NEAREST | cv.WARP_INVERSE_MAP)
    compare = np.zeros_like(BASE)
    for ax,ay in STABLE.astype(int): cv.circle(compare,(ax,ay),18,1,-1)
    idx = (compare>0)&(valid>0)
    a,b = BASE[idx].astype(np.float32),registered[idx].astype(np.float32)
    gain = np.clip((np.percentile(a,85)-np.percentile(a,15))/max(8,np.percentile(b,85)-np.percentile(b,15)), .75,1.28) if a.size>40 else 1.
    bias = np.clip(np.median(a)-gain*np.median(b), -25, 25) if a.size>40 else 0.
    matched_luma = np.where(valid>0,np.clip(registered.astype(np.float32)*gain+bias,0,255),0).astype(np.float32)
    return matched_luma, valid, {'scale':float(scale),'offset':offset.round(2).tolist(),'stableMatches':int(np.count_nonzero(keep)),
        'matchScores':[round(x,3) for x in confidence], 'templateScore':round(score,3),
        'stableRmsSourcePx':round(error,2) if error is not None else None, 'contrastGain':round(float(gain),3),
        'brightnessOffset':round(float(bias),2),'stablePoints':anchors.round(1).tolist(),'matchedPointsSource':target.round(1).tolist(),
        'validPortraitFraction':round(float(np.mean(valid>0)),3)}


def smooth(a, b, x):
    t=np.clip((x-a)/(b-a),0,1)
    return t*t*(3-2*t)


def fit_line(img, guide, radius, kind):
    soft = cv.GaussianBlur(img,(0,0),1.35)
    dy = cv.Sobel(soft,cv.CV_32F,0,1,ksize=3)/8
    output=[]
    for x,y in guide:
        xx=int(round(np.clip(x,2,WIDTH-3))); yy=int(round(np.clip(y,radius+3,HEIGHT-radius-4)))
        ys=np.arange(yy-radius,yy+radius+1)
        lum=soft[ys,xx-2:xx+3].mean(axis=1)
        grad=dy[ys,xx-2:xx+3].mean(axis=1)
        if kind=='dark': energy=-lum*.65 + np.abs(grad)*.22
        elif kind=='upper': energy=-grad
        else: energy=grad
        best=np.argmax(energy - np.abs(ys-y)*(.64 if kind=='dark' else .34))
        output.append([x,float(ys[best])])
    return np.array(output,np.float32)


def ellipse_weight(cx,cy,rx,ry):
    return 1-smooth(.28,1,np.hypot((V[:,0]-cx)/rx,(V[:,1]-cy)/ry))


def fit_iris(img, centre, hint, photo_id):
    radius=18
    # Radial dark disk against adjacent sclera; prefer the indicated quadrant.
    padx,pady=hint
    seed=centre+np.array([padx,pady])
    blur=cv.GaussianBlur(img,(0,0),2)
    best=(-1.e9,seed)
    for x in range(round(seed[0])-10,round(seed[0])+11,2):
        for y in range(round(seed[1])-9,round(seed[1])+10,2):
            disk=np.mean([blur[y+dv,x+du] for du,dv in ((0,0),(-6,0),(6,0),(0,-4),(0,4))])
            side=np.mean([blur[y+dv,x+du] for du,dv in ((-radius-3,2),(radius+3,2),(-radius,4),(radius,4))])
            score=side-disk-math.hypot(x-seed[0],y-seed[1])*1.35
            if score>best[0]: best=(score,np.array([x,y]))
    found=best[1]-centre
    return centre+np.clip(found,(-39,-24),(39,24)) if photo_id.startswith('gaze-') else centre


def influence_fit(centres, shifts, radius, weight):
    # Gaussian least-squares interpolation is smooth away from the landmarks;
    # the feather takes it to exactly zero beyond the affected photo region.
    squared=np.sum((centres[:,None,:]-centres[None,:,:])**2,axis=-1)
    matrix=np.exp(-squared/(radius*radius)) + np.eye(len(centres))*.075
    coefficients=np.linalg.solve(matrix,shifts)
    k=np.exp(-np.sum((V[:,None,:]-centres[None,:,:])**2,axis=-1)/(radius*radius))
    return (k@coefficients)*weight[:,None]


def fit_features(photo_id, img):
    landmarks={}
    if photo_id in EYE_HINTS:
        dx,dy,blink=EYE_HINTS[photo_id]
        delta=np.zeros_like(V)
        for side in ('left','right'):
            up=points(side+'UpperLid'); lo=points(side+'LowerLid'); iris=points(side+'Iris')[0]
            min_x,max_x=up[0,0],up[-1,0]; centre=(min_x+max_x)*.5
            # Fit the actual lash position at the photographed closed boundary.
            span=np.maximum(2,lo[:,1]-up[:,1]); move=np.sin(np.linspace(0,np.pi,len(up)))
            up_guide=up.copy(); lo_guide=lo.copy()
            stage={'blink-25':.59, 'blink-50':.73, 'blink-75':.98, 'blink-full':1.10}.get(photo_id, blink*.78)
            up_guide[:,1]+=stage*span+min(0,dy)*.19*move
            lo_guide[:,1]-=blink*span*.14
            u=fit_line(img,up_guide,13,'dark'); l=fit_line(img,lo_guide,8,'lower')
            u[:,1]=u[:,1]*.79+up_guide[:,1]*.21
            l[:,1]=l[:,1]*.43+lo_guide[:,1]*.57
            if blink>=.77: l[:,1]=u[:,1]+np.maximum(2,(1-blink)*span)*.75
            l[:,1]=np.maximum(u[:,1]+2,l[:,1]); u[[0,-1]]=up[[0,-1]]; l[[0,-1]]=lo[[0,-1]]
            fitted_iris=fit_iris(img,iris,(dx,dy),photo_id)
            ids=[up[1:-1],lo[1:-1]]; target=[u[1:-1],l[1:-1]]
            if photo_id.startswith('gaze-'):
                ids.append(np.array([iris])); target.append(np.array([fitted_iris]))
            a=np.vstack(ids); b=np.vstack(target)
            delta+=influence_fit(a,b-a,24,ellipse_weight(centre,iris[1],78,51))
            landmarks.update({side+'UpperLid':u.round(2).tolist(),side+'LowerLid':l.round(2).tolist(),
                              side+'Iris':fitted_iris.round(2).tolist() if blink < .77 else None})
        return delta,landmarks
    if photo_id in MOUTH_HINTS:
        width, aperture, dx=MOUTH_HINTS[photo_id]
        upper=points('upperLip'); seam=points('lipSeam'); lower=points('lowerLip')
        anchors=np.vstack([upper[1:-1], seam[1:-1], lower[1:-1],seam[[0,-1]]])
        fraction=np.sin(np.linspace(0,np.pi,len(seam)))**.85
        xcentre=466
        # Target profiles are fitted to the visible upper edge, lip seam or
        # interior and lower edge. A mouth photo supplies the actual interior.
        ug=upper.copy(); sg=seam.copy(); lg=lower.copy()
        for guide in (ug,sg,lg): guide[:,0]=xcentre+(guide[:,0]-xcentre)*width+dx
        ug[:,1]-=np.clip(aperture-16,0,80)*.14*fraction
        sg[:,1]+=aperture*.38*fraction
        lg[:,1]+=aperture*.63*fraction
        if photo_id in ('mouth-ee','mouth-smile','mouth-open-smile'):
            rise=15*(1-fraction); ug[:,1]-=rise; sg[:,1]-=rise; lg[:,1]-=rise
        if photo_id=='mouth-frown':
            fall=15*(1-fraction); ug[:,1]+=fall; sg[:,1]+=fall; lg[:,1]+=fall
        u=fit_line(img,ug,10,'upper'); s=fit_line(img,sg,11,'dark'); l=fit_line(img,lg,12,'lower')
        s[:,1]=s[:,1]*.65+sg[:,1]*.35; u[:,1]=u[:,1]*.57+ug[:,1]*.43; l[:,1]=l[:,1]*.57+lg[:,1]*.43
        s[1:-1,1]=np.clip(s[1:-1,1],u[1:-1,1]+3,np.maximum(u[1:-1,1]+4,l[1:-1,1]-3))
        targets=np.vstack([u[1:-1],s[1:-1],l[1:-1],s[[0,-1]]]); shifts=targets-anchors
        field=influence_fit(anchors,shifts,43,ellipse_weight(466,701,171,157))
        return field,{'upperLip':u.round(2).tolist(),'lipSeam':s.round(2).tolist(),'lowerLip':l.round(2).tolist()}
    if photo_id.startswith('brow-'):
        delta=np.zeros_like(V)
        for side in ('left','right'):
            up=points(side+'BrowTop'); lo=points(side+'BrowLower'); n=len(up)
            guide=up.copy(); direction=1 if side=='left' else -1
            edge=np.linspace(.2,1,n)[::direction]
            dy={'brow-inner-up':-20*edge, 'brow-outer-up':-18*edge[::-1], 'brow-down':10+edge*4}[photo_id]
            guide[:,1]+=dy
            fit=fit_line(img,guide,14,'upper'); fit[:,1]=fit[:,1]*.65+guide[:,1]*.35
            moves=fit-up
            delta+=influence_fit(up,moves,32,ellipse_weight(up[:,0].mean(),up[:,1].mean(),103,72))
            landmarks[side+'BrowTop']=fit.round(2).tolist()
            landmarks[side+'BrowLower']=(lo+moves).round(2).tolist()
        return delta,landmarks
    # For comparison-only frontal/expression photos, save search-based contour
    # proposals as well. Angled heads retain only the independently localized
    # stable anchors; frontal contour guesses would be misleading for them.
    return np.zeros_like(V),{}


def safe_delta(delta):
    tri=np.asarray(TRIS)
    def cross(a):
        q=a[tri]; u=q[:,1]-q[:,0]; v=q[:,2]-q[:,0]
        return u[:,0]*v[:,1]-u[:,1]*v[:,0]
    a=cross(V)
    scale=1.
    while np.any(cross(V+delta*scale)<a*.19): scale*=.87
    return delta*scale,scale


def canonical(img, delta):
    # A single inverse map per image aligns its photographed features to the
    # neutral mesh. Runtime moves the mesh to the interpolated landmarks first.
    y,x=np.mgrid[:ROWS,:COLS].astype(np.float32)
    xx=(x+.5)*((WIDTH+40)/COLS)-20; yy=(y+.5)*((HEIGHT+60)/ROWS)-30
    mapx=xx.copy(); mapy=yy.copy()
    neutral=(V+PAD)*np.array([COLS/(WIDTH+40), ROWS/(HEIGHT+60)])-.5
    for tri in TRIS:
        if not np.any(delta[tri]): continue
        corners=neutral[tri].astype(np.float32)
        x0,y0=np.maximum(0,np.floor(corners.min(axis=0)).astype(int)); x1,y1=np.minimum((COLS,ROWS),np.ceil(corners.max(axis=0)).astype(int)+1)
        if x0>=x1 or y0>=y1: continue
        cy,cx=y[y0:y1,x0:x1],x[y0:y1,x0:x1]
        a,b,c=corners
        den=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1])
        t=((b[1]-c[1])*(cx-c[0])+(c[0]-b[0])*(cy-c[1]))/den
        u=((c[1]-a[1])*(cx-c[0])+(a[0]-c[0])*(cy-c[1]))/den
        k=1-t-u
        inside=(t>=-1.e-4)&(u>=-1.e-4)&(k>=-1.e-4)
        for i,(target,base) in enumerate(((mapx,xx),(mapy,yy))):
            d=t*delta[tri[0],i]+u*delta[tri[1],i]+k*delta[tri[2],i]
            target[y0:y1,x0:x1][inside]=(base[y0:y1,x0:x1]+d)[inside]
    return cv.remap(img,mapx,mapy,cv.INTER_LINEAR,borderMode=cv.BORDER_CONSTANT)


def bake_iris_plate():
    # Isolate the real iris/pupil/catchlight as a signed detail relative to
    # same-row sclera. Preserve photographed lid edges in the aperture mask.
    canvas=np.zeros((HEIGHT,WIDTH,3),np.float32); canvas[:,:,2]=128
    luma=BASE.astype(np.float32)
    for side in ('left','right'):
        upper=points(side+'UpperLid'); lower=points(side+'LowerLid'); x0,y0=points(side+'Iris')[0]
        upper=upper.copy(); lower=lower.copy(); upper[1:-1,1]+=4; lower[1:-1,1]-=1
        vertices=np.vstack([upper,lower[::-1]]).round().astype(np.int32)
        mask=np.zeros((HEIGHT,WIDTH),np.uint8); cv.fillPoly(mask,[vertices],255)
        mask=cv.GaussianBlur(mask.astype(np.float32)/255,(0,0),1.6)
        canvas[:,:,1]=np.maximum(canvas[:,:,1],mask*255)
        for y in range(int(y0)-24,int(y0)+25):
            # The whites on opposite sides carry the photo's own shadows.
            a=luma[y-2:y+3,int(x0)-33:int(x0)-22].flatten()
            b=luma[y-2:y+3,int(x0)+22:int(x0)+33].flatten()
            lo,hi=np.percentile(a,74),np.percentile(b,74)
            for x in range(int(x0)-24,int(x0)+25):
                radius=math.hypot((x-x0)/21.0,(y-y0+3)/22.0)
                feather=(1-smooth(.83,1.12,radius))*mask[y,x]
                if feather<=0: continue
                weight=np.clip((x-x0+24)/48,0,1)
                substrate=lo*(1-weight)+hi*weight
                canvas[y,x,2]=128+(substrate-luma[y,x])*feather*.58
    prepared=np.stack([canonical(canvas[:,:,i],np.zeros_like(V)) for i in range(3)],axis=-1)
    # canonical outside the original photo is zero; the patch mask is also zero.
    cv.imwrite(str(POSE/'pose-eye-plate.png'),np.clip(np.rint(prepared),0,255).astype(np.uint8))


def main():
    cv.setNumThreads(4)
    OUTPUT.mkdir(parents=True,exist_ok=True)
    manifest=json.loads((POSE/'poses.json').read_text(encoding='utf8'))
    active=[]; log=[]; tiles=[]
    neutral=canonical(BASE.astype(np.float32),np.zeros_like(V))
    eye_item=next((entry for entry in manifest['poses'] if entry['id']=='eye-neutral'),None)
    eye_registration=align(cv.imread(str(POSE/eye_item['file']),cv.IMREAD_GRAYSCALE),False,5) if eye_item else None
    locked_camera=(eye_registration[2]['scale'],np.array(eye_registration[2]['offset'])) if eye_registration else None
    for entry in manifest['poses']:
        key=entry['id']; is_head=entry['region']=='head'; tile=cv.imread(str(POSE/entry['file']),cv.IMREAD_GRAYSCALE)
        if tile is None: raise ValueError(entry['file'])
        locked=locked_camera if key.startswith('blink-') else None
        aligned,valid,score=eye_registration if key=='eye-neutral' else align(tile,is_head,entry['sheet'],locked)
        if locked: score['cameraNote']='Shared camera fit from the relaxed eye-sheet cell'
        raw_delta,detected=fit_features(key,aligned)
        if not detected and not is_head:
            for name in ('leftUpperLid','leftLowerLid','rightUpperLid','rightLowerLid','leftBrowTop','rightBrowTop','upperLip','lipSeam','lowerLip'):
                kind='lower' if 'LowerLid' in name or name=='lowerLip' else 'dark' if name=='lipSeam' or 'UpperLid' in name else 'upper'
                detected[name]=fit_line(aligned,points(name),15,kind).round(2).tolist()
            score['featureNote']='Approximate contour proposals; not validated for motion'
        displacement,geometry_scale=safe_delta(raw_delta)
        minimum_points=2 if entry['sheet']==5 else 3
        usable=key in TRACK and score['stableMatches']>=minimum_points and score['templateScore']>=.44
        warnings=[]
        if score['stableMatches']<3 or score['templateScore']<.28: warnings.append('Weak stable-point registration')
        if score['stableRmsSourcePx'] is not None and score['stableRmsSourcePx']>5: warnings.append('Some stable-point matches disagree')
        if is_head: warnings.append('No calibrated angle or complete hair/shoulder coverage: comparison only')
        if key in ('blink-25','blink-50','blink-75'): warnings.append('Caption is approximate; adjacent lid stages look similar')
        if key in ('mouth-th','mouth-lt'): warnings.append('Tongue position is not distinct; comparison only')
        if geometry_scale<.75: warnings.append('Local displacement reduced to prevent folding')
        if usable:
            delta=np.round(displacement,2)
            picture=canonical(aligned,delta)
            mask=canonical(valid.astype(np.float32),delta)
            encoded=np.where(mask>245,np.clip(np.rint((picture-neutral)*.49+128),0,255),128).astype(np.uint8)
            tiles.append(encoded)
            frame={'id':key,'layer':len(tiles),'region':TRACK[key],
                   'delta':[[int(i),float(d[0]),float(d[1])] for i,d in enumerate(delta.tolist()) if abs(d[0])+abs(d[1])>=.05]}
            if key.startswith('gaze-'):
                frame['irisShift']=[(np.array(detected[side+'Iris'])-points(side+'Iris')[0]).round(2).tolist() for side in ('left','right')]
            active.append(frame)
        log.append({'id':key,'sheet':entry['sheet'],'points':detected,'rigUsable':usable,'flags':warnings,
                    'poseMotionScale':round(geometry_scale,3),**score})
    atlas_cols=6
    atlas=np.full((ROWS*math.ceil(len(tiles)/atlas_cols),COLS*atlas_cols),128,np.uint8)
    for i,tile in enumerate(tiles):
        x=i%atlas_cols*COLS;y=i//atlas_cols*ROWS; atlas[y:y+ROWS,x:x+COLS]=tile
    cv.imwrite(str(POSE/'pose-deltas.png'),atlas)
    bake_iris_plate()
    data={'version':1,'columns':COLS,'rows':ROWS,'atlasColumns':atlas_cols,'frames':active}
    (POSE/'pose-runtime.json').write_text(json.dumps(data, separators=(',',':'))+'\n',encoding='utf8')
    (POSE/'landmarks.json').write_text(json.dumps({'method':'offline stable-patch registration and pose-specific gradient guides','images':log},indent=2)+'\n',encoding='utf8')
    (OUTPUT/'alignment.json').write_text(json.dumps(log,indent=2)+'\n',encoding='utf8')
    lines=['# Face Lab alignment report','','RMS counts source-tile pixels; the saved per-point data is in `alignment.json`.','Comparison-only does not mean the original is discarded.','','| Crop | Stable points | RMS | Rig | Flags |','|---|---:|---:|---|---|']
    for item in log: lines.append(f"| {item['id']} | {item['stableMatches']} | {item['stableRmsSourcePx']} | {'Preview' if item['rigUsable'] else 'Comparison only'} | {'; '.join(item['flags'])} |")
    (OUTPUT/'alignment.md').write_text('\n'.join(lines)+'\n',encoding='utf8')
    print(f'Saved {len(log)} offline registrations and {len(active)} preview textures.')


if __name__=='__main__': main()
