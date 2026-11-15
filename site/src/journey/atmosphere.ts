import * as THREE from "three";
import { BlendFunction, Effect, EffectAttribute } from "postprocessing";
import { LIGHT_MASKS } from "../scene/hall-light";

/** What the air in the hall is doing this frame. The hall owns the values;
 * the engine hands them to the stage. Everything at zero costs nothing. */
export interface Air {
  /** Toward the noon sun (the bake's direction). */
  sunDir: THREE.Vector3;
  /** Strength of the shafts under the roof slots. */
  shafts: number;
  /** Toward the dawn sun. */
  dawnDir: THREE.Vector3;
  /** Strength of the rays through the glazed wall. */
  rays: number;
  /** Haze: extinction per metre and the luminance it scatters toward. */
  haze: number;
  hazeLum: number;
}

/** Light in the air, marched through the hall from the camera to whatever
 * the pixel's depth says is there, so a robot standing in a shaft cuts it. */
const VOLUME_FRAG = /* glsl */ `
  uniform mat4 uProjInv;
  uniform mat4 uCamWorld;
  uniform vec3 uSunDir;
  uniform vec3 uDawnDir;
  uniform float uShafts;
  uniform float uRays;
  uniform float uHaze;
  uniform float uHazeLum;
  uniform float uJitter;
  ${LIGHT_MASKS}
  float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
  float phase(float c, float g) { return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); }

  void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
    vec3 col = inputColor.rgb;
    if (uShafts + uRays + uHaze > 0.0002) {
      vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
      v /= v.w;
      vec3 ro = uCamWorld[3].xyz;
      vec3 rd = (uCamWorld * v).xyz - ro;
      float dist = length(rd);
      rd /= dist;
      vec3 inv = 1.0 / (rd + vec3(1e-5));
      vec3 t0 = (vec3(-8.0, 0.0, -5.5) - ro) * inv;
      vec3 t1 = (vec3(8.0, 5.2, 5.5) - ro) * inv;
      vec3 tn = min(t0, t1);
      vec3 tf = max(t0, t1);
      float ta = max(max(tn.x, tn.y), max(tn.z, 0.0));
      float tb = min(min(tf.x, tf.y), min(tf.z, dist));
      if (tb > ta) {
        float span = tb - ta;
        col = mix(col, vec3(uHazeLum), 1.0 - exp(-span * uHaze));
        if (uShafts + uRays > 0.0002) {
          float n = ign(gl_FragCoord.xy + uJitter);
          float stepLen = span / float(VOLUME_STEPS);
          float a = 0.0;
          float b = 0.0;
          for (int i = 0; i < VOLUME_STEPS; i++) {
            vec3 p = ro + rd * (ta + (float(i) + n) * stepLen);
            if (uShafts > 0.0) a += skylightMask(p);
            if (uRays > 0.0) b += dawnMask(p);
          }
          col += stepLen * (a * uShafts * phase(dot(rd, uSunDir), 0.35) + b * uRays * phase(dot(rd, uDawnDir), 0.45));
        }
      }
    }
    outputColor = vec4(col, inputColor.a);
  }
`;

export class VolumeEffect extends Effect {
  constructor(camera: THREE.PerspectiveCamera, steps: number) {
    super("VolumeEffect", VOLUME_FRAG, {
      blendFunction: BlendFunction.SET,
      attributes: EffectAttribute.DEPTH,
      defines: new Map([["VOLUME_STEPS", String(steps)]]),
      uniforms: new Map<string, THREE.Uniform>([
        ["uProjInv", new THREE.Uniform(camera.projectionMatrixInverse)],
        ["uCamWorld", new THREE.Uniform(camera.matrixWorld)],
        ["uSunDir", new THREE.Uniform(new THREE.Vector3(0, 1, 0))],
        ["uDawnDir", new THREE.Uniform(new THREE.Vector3(1, 0.1, 0))],
        ["uShafts", new THREE.Uniform(0)],
        ["uRays", new THREE.Uniform(0)],
        ["uHaze", new THREE.Uniform(0)],
        ["uHazeLum", new THREE.Uniform(0)],
        ["uJitter", new THREE.Uniform(0)],
      ]),
    });
  }

  set(air: Air | null, time: number): void {
    const u = this.uniforms;
    u.get("uShafts")!.value = air?.shafts ?? 0;
    u.get("uRays")!.value = air?.rays ?? 0;
    u.get("uHaze")!.value = air?.haze ?? 0;
    if (!air) return;
    (u.get("uSunDir")!.value as THREE.Vector3).copy(air.sunDir);
    (u.get("uDawnDir")!.value as THREE.Vector3).copy(air.dawnDir);
    u.get("uHazeLum")!.value = air.hazeLum;
    // The march is dithered; moving the pattern lets the grain hide it.
    u.get("uJitter")!.value = Math.floor(time * 30) % 61;
  }
}

/** The print: a gentle S-curve, and a toner that warms the highlights of
 * the one chapter that is about first light. At `warm` 0 it is neutral. */
const GRADE_FRAG = /* glsl */ `
  uniform float uContrast;
  uniform float uWarm;
  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    vec3 c = sqrt(clamp(inputColor.rgb, 0.0, 1.0));
    c = mix(c, c * c * (3.0 - 2.0 * c), uContrast);
    c *= c;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    vec3 tone = mix(vec3(0.985, 1.0, 1.025), vec3(1.045, 1.0, 0.94), smoothstep(0.08, 0.8, l));
    c *= mix(vec3(1.0), tone, uWarm);
    outputColor = vec4(c, inputColor.a);
  }
`;

export class GradeEffect extends Effect {
  constructor() {
    super("GradeEffect", GRADE_FRAG, {
      blendFunction: BlendFunction.SET,
      uniforms: new Map<string, THREE.Uniform>([
        ["uContrast", new THREE.Uniform(0.35)],
        ["uWarm", new THREE.Uniform(0)],
      ]),
    });
  }
  set(contrast: number, warm: number): void {
    this.uniforms.get("uContrast")!.value = contrast;
    this.uniforms.get("uWarm")!.value = warm;
  }
}
