import { Fn, agxToneMapping, float, mix, vec3 } from 'three/tsl';

// HDR gain, as on days 16 and 17: scene luminance up to KNEE keeps the SDR
// output; above it the gain rises smoothly over SPAN stops to the display's
// peak, so the windows and sunlit stone gain range.
export const KNEE = .5, SPAN = 6;
const REC709 = vec3(.2126, .7152, .0722);

// Scene-linear radiance in, linear display values out (renderOutput applies
// the sRGB encoding afterwards): AgX, which rolls a warm, very bright source
// off to white instead of skewing it orange, then saturation and contrast
// about mid-grey in display space, with a soft shoulder at SDR white. On an HDR display
// that result times one gain per pixel, from the exposed luminance, so every
// colour keeps its SDR chromaticity. Headroom 1 is SDR.
export const filmicHDR = Fn(([radiance, saturation, contrast, headroom]) => {
  // Sun through clear glass can exceed the top of AgX's input range.
  // Ease only that bright tail into range, scaling all channels alike.
  // f(x) = sqrt(2x - 1) above one joins the unchanged portion at slope 1.
  const light = radiance.max(0).toVar(), exposed = light.dot(REC709).toVar();
  const high = exposed.max(1);
  const scale = high.mul(2).sub(1).sqrt().div(high);
  const mapped = agxToneMapping(light.mul(scale), float(1)).clamp().toVar();
  const luminance = mapped.dot(REC709);
  const graded = mix(vec3(luminance), mapped, saturation).max(0).div(.18).pow(contrast).mul(.18);
  const stops = exposed.div(KNEE).max(1e-6).log2().div(SPAN).clamp().toVar();
  const gain = stops.mul(stops).mul(stops.mul(-2).add(3)).mul(headroom.sub(1)).add(1);
  // Contrast can push AgX highlights well past display white. Roll off
  // only that upper range, retaining texture in the sunlit limestone.
  const excess = graded.sub(.67).max(0);
  const shoulder = graded.min(.67).add(excess.mul(.33).div(excess.add(.33)));
  return shoulder.mul(gain);
});
