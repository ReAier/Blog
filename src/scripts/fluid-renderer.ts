import { createFrameGate } from '../lib/motion';

const VERTEX = `attribute vec2 position;void main(){gl_Position=vec4(position,0.,1.);}`;
const FRAGMENT = `
precision mediump float;
uniform vec2 resolution, pointer;
uniform float time, intensity, darkMode;
uniform vec3 accent;

float wave(vec2 p) {
  return sin(p.x * 2.1 + time * .18) + sin(p.y * 2.7 - time * .14)
    + sin((p.x + p.y) * 1.4 + time * .11);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - .5 * resolution.xy) / min(resolution.x, resolution.y);
  float field = wave(uv + pointer * .08) * .166;
  float glow = 1. - smoothstep(.05, .72, length(uv - pointer * .22) + field * .12);
  vec3 paper = mix(vec3(.94, .92, .89), vec3(.055, .06, .075), darkMode);
  vec3 color = mix(paper, accent, .12 + .16 * glow + .06 * field);
  float alpha = intensity * (.16 + .24 * glow);
  // Preserve the original SRC_ALPHA blend on a cleared surface, including
  // the alpha channel, without clearing and blending the whole canvas.
  gl_FragColor = vec4(color * alpha, alpha * alpha);
}`;

interface FluidResources {
  program: WebGLProgram;
  buffer: WebGLBuffer;
  position: number;
  resolution: WebGLUniformLocation | null;
  pointer: WebGLUniformLocation | null;
  time: WebGLUniformLocation | null;
  intensity: WebGLUniformLocation | null;
  accent: WebGLUniformLocation | null;
  darkMode: WebGLUniformLocation | null;
}

function compileShader(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Unable to create WebGL shader.');

  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader) || 'Unable to compile WebGL shader.';
    gl.deleteShader(shader);
    throw new Error(message);
  }

  return shader;
}

function createResources(gl: WebGLRenderingContext): FluidResources {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram();

  if (!program) {
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    throw new Error('Unable to create WebGL program.');
  }

  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const message = gl.getProgramInfoLog(program) || 'Unable to link WebGL program.';
    gl.deleteProgram(program);
    throw new Error(message);
  }

  const buffer = gl.createBuffer();
  if (!buffer) {
    gl.deleteProgram(program);
    throw new Error('Unable to create WebGL buffer.');
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );

  return {
    program,
    buffer,
    position: gl.getAttribLocation(program, 'position'),
    resolution: gl.getUniformLocation(program, 'resolution'),
    pointer: gl.getUniformLocation(program, 'pointer'),
    time: gl.getUniformLocation(program, 'time'),
    intensity: gl.getUniformLocation(program, 'intensity'),
    accent: gl.getUniformLocation(program, 'accent'),
    darkMode: gl.getUniformLocation(program, 'darkMode'),
  };
}

interface FluidSettings {
  type: 'configure';
  width: number;
  height: number;
  fps: 30 | 60;
  intensity: number;
  accent: readonly [number, number, number];
  dark: boolean;
}

export type FluidUpdate = FluidSettings
  | { type: 'pointer'; x: number; y: number }
  | { type: 'pause' | 'disable' | 'dispose' };

export function createFluidRenderer(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  fallback: (enabled: boolean) => void,
) {
  let settings: FluidSettings | undefined;
  let paused = true;
  let contextLost = false;
  let unavailable = false;
  let gl: WebGLRenderingContext | null = null;
  let resources: FluidResources | null = null;
  let frame = 0;
  let frameGate: ((time: number) => boolean) | undefined;
  let pointerX = 0;
  let pointerY = 0;
  let targetX = 0;
  let targetY = 0;
  let lastTime = 0;
  let elapsed = 0;
  let animateUntil = 0;

  const canRun = () => !paused && !contextLost && !unavailable;

  const destroyResources = () => {
    if (gl && resources && !contextLost) {
      gl.deleteBuffer(resources.buffer);
      gl.deleteProgram(resources.program);
    }
    resources = null;
  };

  const stop = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
  };

  const render = (time: number) => {
    frame = 0;
    if (!canRun() || !gl || !resources) return;
    if (frameGate?.(time)) {
      const delta = lastTime ? Math.min(time - lastTime, 100) : 16;
      lastTime = time;
      elapsed += delta;
      const ease = 1 - Math.exp(-delta / 230);
      pointerX += (targetX - pointerX) * ease;
      pointerY += (targetY - pointerY) * ease;
      gl.uniform2f(resources.pointer, pointerX, pointerY);
      gl.uniform1f(resources.time, elapsed / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    // Keep the last painted frame when reading, and wake only on interaction.
    if (time < animateUntil) frame = requestAnimationFrame(render);
    else lastTime = 0;
  };

  const wake = () => {
    if (!resources || !canRun()) return;
    animateUntil = performance.now() + 1600;
    if (!frame) frame = requestAnimationFrame(render);
  };

  const configure = (next: FluidSettings) => {
    paused = false;
    settings = next;
    if (!canRun()) return;
    try {
      if (!resources || !gl) {
        gl = canvas.getContext('webgl', {
          alpha: true, antialias: false, premultipliedAlpha: true, depth: false, powerPreference: 'low-power',
        });
        if (!gl) throw new Error('WebGL unavailable');
        resources = createResources(gl);
        gl.useProgram(resources.program);
        gl.enableVertexAttribArray(resources.position);
        gl.vertexAttribPointer(resources.position, 2, gl.FLOAT, false, 0, 0);
        fallback(false);
      }
      frameGate = createFrameGate(next.fps);
      if (canvas.width !== next.width) canvas.width = next.width;
      if (canvas.height !== next.height) canvas.height = next.height;
      gl.viewport(0, 0, next.width, next.height);
      gl.uniform2f(resources.resolution, next.width, next.height);
      gl.uniform3f(resources.accent, ...next.accent);
      gl.uniform1f(resources.darkMode, next.dark ? 1 : 0);
      gl.uniform1f(resources.intensity, next.intensity);
      wake();
    } catch {
      stop();
      destroyResources();
      unavailable = true;
      fallback(true);
    }
  };

  const lost = (event: Event) => {
    event.preventDefault();
    contextLost = true;
    stop();
    resources = null;
    fallback(true);
  };
  const restored = () => {
    contextLost = false;
    if (settings && !paused) configure(settings);
  };
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);

  return (update: FluidUpdate) => {
    if (update.type === 'configure') {
      configure(update);
    } else if (update.type === 'pointer') {
      targetX = update.x;
      targetY = update.y;
      wake();
    } else {
      paused = true;
      stop();
      if (update.type === 'pause') return;
      settings = undefined;
      destroyResources();
      canvas.width = canvas.height = 1;
      if (update.type === 'dispose') {
        canvas.removeEventListener('webglcontextlost', lost);
        canvas.removeEventListener('webglcontextrestored', restored);
      }
    }
  };
}
