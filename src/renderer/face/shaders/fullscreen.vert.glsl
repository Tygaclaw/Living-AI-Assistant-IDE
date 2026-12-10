#version 300 es
// One big triangle that covers the whole target. Every face pass uses it.
in vec2 a_position;
void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
}
