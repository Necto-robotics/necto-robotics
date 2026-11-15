/** The hall's light, written once as GLSL and shared by everything that has
 * to agree about it: the baked surfaces (dawn light and the floor's
 * reflection of the glazed wall), the dust, the sky behind the glazing and
 * the volumetric pass in `journey/atmosphere.ts`.
 *
 * Two sources:
 *   skylight - the noon sun through the six roof slots (the direction the
 *              lightmap was baked with), chapters 00 and 03
 *   dawn     - a low sun through the glazed end wall at +X, chapter 06
 *
 * Dimensions mirror assets-src/blender/build_hall.py: interior 16 x 5.2 x 11,
 * twelve mullions 0.09 wide on a 10/11 pitch, sill 0.12, head 4.9. */

export const HALL = { W: 16, H: 5.2, D: 11, slots: 6, beam: 0.62 } as const;

/** Needs `uniform vec3 uSunDir, uDawnDir;` declared by the includer. */
export const LIGHT_MASKS = /* glsl */ `
  float skylightMask(vec3 p) {
    float back = (5.2 - p.y) / uSunDir.y;
    float pitch = 16.0 / 6.0;
    float slot = pitch * 0.38;
    float cell = mod(p.x + uSunDir.x * back + 8.0, pitch) - pitch * 0.5;
    float soft = 0.03 + back * 0.012;
    float m = 1.0 - smoothstep(slot * 0.5 - soft, slot * 0.5 + soft, abs(cell));
    return m * (1.0 - smoothstep(4.8, 5.0, abs(p.z + uSunDir.z * back)));
  }
  float mullionMask(float z, float soft) {
    float pitch = 10.0 / 11.0;
    float c = abs(mod(z + 5.0 + pitch * 0.5, pitch) - pitch * 0.5);
    return smoothstep(0.045 - soft, 0.045 + soft, c) * (1.0 - smoothstep(5.25, 5.45, abs(z)));
  }
  float windowMask(vec3 h, float soft) {
    return smoothstep(0.12 - soft, 0.12 + soft, h.y) * (1.0 - smoothstep(4.9 - soft, 4.9 + soft, h.y)) * mullionMask(h.z, soft);
  }
  /* How much of the dawn sun reaches p through the glazed wall. The
     penumbra widens with distance from the mullion that casts it. */
  float dawnMask(vec3 p) {
    float t = (8.0 - p.x) / max(uDawnDir.x, 0.05);
    vec3 h = p + uDawnDir * t;
    return windowMask(h, 0.012 + t * 0.011) * step(p.x, 7.95);
  }
`;

/** Needs `uniform vec3 uDawnDir; uniform float uSkyLevel, uSunVis;`. */
export const DAWN_SKY = /* glsl */ `
  vec3 dawnSky(vec3 dir) {
    float e = dir.y;
    float band = exp(-max(e, 0.0) * 9.0);
    float sky = mix(0.05, 0.95, band);
    // Below the horizon: the ground outside, lifted by haze at the line.
    float ground = 0.03 + 0.5 * exp(e * 30.0);
    // A low ridge line outside, so the sun has something to rise over.
    float az = atan(dir.z, dir.x);
    float ridge = 0.012 + 0.009 * sin(az * 7.0 + 1.0) + 0.005 * sin(az * 19.0);
    float base = mix(min(sky, ground), sky, smoothstep(ridge - 0.002, ridge + 0.002, e));
    float cs = max(dot(dir, uDawnDir), 0.0);
    float above = smoothstep(ridge - 0.003, ridge + 0.004, e);
    float disc = smoothstep(0.99955, 0.99985, cs) * above;
    float glow = pow(cs, 420.0) * 5.0 + pow(cs, 48.0) * 1.1 + pow(cs, 6.0) * 0.3;
    return vec3(uSkyLevel * (base + uSunVis * (disc * 22.0 + glow * (0.35 + 0.65 * above))));
  }
`;
