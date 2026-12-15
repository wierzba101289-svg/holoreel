const cardCenterY = 0.18;
const cardWidthRatio = 0.775;
const foilCellPixels = 12;
const fullTurn = 2 * Math.PI;
const degrees = Math.PI / 180;

let card;
let shadow;
let shadowY;
let duration;

function makeBackdrop(THREE) {
  const canvas = document.createElement('canvas');
  canvas.width = 360;
  canvas.height = 640;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, 640);
  gradient.addColorStop(0, '#13192b');
  gradient.addColorStop(0.49, '#29354c');
  gradient.addColorStop(0.75, '#1d263b');
  gradient.addColorStop(1, '#111525');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 360, 640);

  ctx.scale(360, 640);
  const vignette = ctx.createRadialGradient(0.48, 0.42, 0.12, 0.48, 0.42, 0.70);
  vignette.addColorStop(0, 'rgba(2, 4, 12, 0)');
  vignette.addColorStop(0.65, 'rgba(2, 4, 12, 0.26)');
  vignette.addColorStop(1, 'rgba(2, 4, 12, 0.84)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, 1, 1);

  const backdrop = new THREE.CanvasTexture(canvas);
  backdrop.colorSpace = THREE.SRGBColorSpace;
  return backdrop;
}

function makeShadow(THREE, width) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 6, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(1, 2, 7, 0.79)');
  gradient.addColorStop(0.50, 'rgba(1, 2, 7, 0.44)');
  gradient.addColorStop(1, 'rgba(1, 2, 7, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(
    new THREE.PlaneGeometry(width * 1.48, 0.35),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false })
  );
}

function makeTitle(THREE, title, y) {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.font = '600 120px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.translate(canvas.width / 2, canvas.height / 2);
  const scale = Math.min(1, 1920 / ctx.measureText(title).width);
  ctx.scale(scale, scale);
  ctx.fillText(title, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, opacity: 0.88, depthWrite: false }));
  sprite.position.y = y;
  sprite.scale.set(1.48, 0.185, 1);
  return sprite;
}

function makeCardMaterial(THREE, texture, width, height, imageAspect, renderWidth, rng) {
  const aspect = width / height;
  const phase = rng();
  const columns = Math.round(renderWidth * cardWidthRatio / foilCellPixels);
  const rows = Math.round(columns / aspect);
  // Each foil cell stores a sparkle position, reflection angle and size.
  const cells = new Uint8Array(columns * rows * 4);
  for (let i = 0; i < cells.length; i++) cells[i] = Math.floor(rng() * 256);
  const grain = new THREE.DataTexture(cells, columns, rows);
  grain.needsUpdate = true;

  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      cardMap: { value: texture },
      cardSize: { value: new THREE.Vector2(width, height) },
      crop: { value: new THREE.Vector2(Math.min(1, aspect / imageAspect), Math.min(1, imageAspect / aspect)) },
      grainMap: { value: grain },
      grainGrid: { value: new THREE.Vector2(columns, rows) },
      foilPhase: { value: phase }
    },
    vertexShader: `
      uniform vec2 cardSize;
      varying vec2 vCardUv;
      varying vec2 vCardPosition;
      varying vec3 vCameraLocal;
      varying vec2 vCardAngle;

      void main() {
        vec4 inView = modelViewMatrix * vec4(position, 1.0);
        vCardPosition = position.xy;
        vCardUv = position.xy / cardSize + 0.5;
        // The card has no object scale. Find the camera in the foil's local axes.
        vCameraLocal = transpose(mat3(modelViewMatrix)) * -modelViewMatrix[3].xyz;
        vCardAngle = normalize(vCameraLocal).xy;
        gl_Position = projectionMatrix * inView;
      }
    `,
    fragmentShader: `
      uniform sampler2D cardMap;
      uniform vec2 cardSize;
      uniform vec2 crop;
      uniform sampler2D grainMap;
      uniform vec2 grainGrid;
      uniform float foilPhase;
      varying vec2 vCardUv;
      varying vec2 vCardPosition;
      varying vec3 vCameraLocal;
      varying vec2 vCardAngle;

      vec3 foilPalette(float phase) {
        return 0.51 + 0.49 * cos(6.2831853 * phase + vec3(0.0, 2.0944, 4.1888));
      }

      void main() {
        float radius = 0.066 * cardSize.x;
        vec2 corner = abs(vCardPosition) - 0.5 * cardSize + radius;
        float sdf = length(max(corner, 0.0)) + min(max(corner.x, corner.y), 0.0) - radius;
        float antialias = max(0.72 * fwidth(sdf), 0.00001);
        if (sdf >= antialias) discard;
        float coverage = 1.0 - smoothstep(-antialias, antialias, sdf);
        float edge = max(-sdf, 0.0);

        vec2 uv = vCardUv - 0.5;
        float diagonal = uv.x + 0.57 * uv.y;
        float sweep = diagonal - 1.25 * vCardAngle.x + 0.24 * vCardAngle.y;
        float distanceFromRibbon = abs(sweep);
        float sheen = 1.0 - smoothstep(0.08, 0.46, distanceFromRibbon);
        float phase = foilPhase + 1.22 * diagonal - 1.42 * vCardAngle.x + 0.58 * vCardAngle.y;
        vec3 spectrum = foilPalette(phase);
        vec3 foil = spectrum;
        if (distanceFromRibbon < 0.145) {
          float core = 1.0 - smoothstep(0.016, 0.083, distanceFromRibbon);
          float fringe = smoothstep(0.039, 0.085, distanceFromRibbon)
            * (1.0 - smoothstep(0.085, 0.145, distanceFromRibbon));
          vec3 splitColor = foilPalette(phase + 5.0 * sweep + 0.52 * uv.y);
          foil = mix(foil, splitColor, 0.80 * fringe);
          foil = mix(foil, vec3(0.86, 0.90, 0.97), 0.46 * core);
        }

        vec2 cell = clamp(vCardUv, 0.0, 0.99999) * grainGrid;
        float groovePhase = 0.5 * (cell.x - 0.45 * cell.y);
        float grooves = 1.0 - smoothstep(0.05, 0.18, abs(fract(groovePhase) - 0.5));
        float foilStrength = mix(0.20, 0.55, sheen) * mix(0.92, 1.0, grooves);

        vec4 fleck = texture2D(grainMap, (floor(cell) + 0.5) / grainGrid);
        vec2 toFleck = fract(cell) - mix(vec2(0.35), vec2(0.65), fleck.xy);
        float grainRadius = mix(0.26, 0.35, fleck.w);
        float innerRadius = grainRadius - 0.08;
        float sparkShape = 1.0 - smoothstep(innerRadius * innerRadius, grainRadius * grainRadius, dot(toFleck, toFleck));
        // A 6% angle window fully lights a fleck, with a fade out to 10%.
        float reflection = abs(fract(fleck.z + vCardAngle.x - 0.33 * vCardAngle.y + 0.5) - 0.5);
        float spark = sparkShape * (1.0 - smoothstep(0.03, 0.05, reflection));

        vec4 print = texture2D(cardMap, uv * crop + 0.5);
        vec3 ink = mix(vec3(0.026, 0.032, 0.059), print.rgb, print.a);
        vec3 color = mix(ink, foil, foilStrength);
        color = mix(color, 0.12 + 0.84 * spectrum.gbr, 0.92 * spark);

        // A narrow bright bevel and darker inner lip give the edge depth.
        if (edge < 0.013) {
          vec3 viewRay = normalize(vCameraLocal - vec3(vCardPosition, 0.0));
          float grazing = 1.0 - clamp(viewRay.z, 0.0, 1.0);
          float bevelSweep = diagonal - 3.0 * viewRay.x + 0.34 * viewRay.y;
          float bevelSheen = 1.0 - smoothstep(0.04, 0.40, abs(bevelSweep));
          float bevelPhase = foilPhase + 0.91 * diagonal - 1.65 * viewRay.x + 0.60 * viewRay.y + 2.8 * grazing;
          float lip = 1.0 - smoothstep(0.007, 0.013, edge);
          float bevel = 1.0 - smoothstep(0.003, 0.008, edge);
          float edgeLight = clamp(0.52 + 0.64 * uv.y - 0.40 * uv.x + 0.18 * viewRay.x, 0.0, 1.0);
          vec3 silver = mix(vec3(0.25, 0.32, 0.45), vec3(0.72, 0.81, 0.90), edgeLight);
          color = mix(color, vec3(0.041, 0.061, 0.103), 0.60 * lip);
          color = mix(color, mix(silver, foilPalette(bevelPhase), 0.14 + 0.22 * bevelSheen), bevel);
        }
        gl_FragColor = vec4(color, coverage);
        #include <colorspace_fragment>
      }
    `
  });
}

export default {
  name: 'holo',
  async setup({ THREE, scene, camera, width: renderWidth, imageAspect, texture, seconds, title, rng }) {
    duration = seconds;
    scene.background = makeBackdrop(THREE);
    const width = camera.getViewSize(camera.position.z, new THREE.Vector2()).x * cardWidthRatio;
    const height = width / THREE.MathUtils.clamp(imageAspect, 0.56, 1);
    const material = makeCardMaterial(THREE, texture, width, height, imageAspect, renderWidth, rng);
    // Leave room outside the SDF for the outer half of the antialiasing ramp.
    card = new THREE.Mesh(new THREE.PlaneGeometry(width + 0.008, height + 0.008), material);
    shadow = makeShadow(THREE, width);
    shadowY = cardCenterY - height * 0.50 - 0.19;
    scene.add(shadow, card);
    if (title) scene.add(makeTitle(THREE, title, cardCenterY - height * 0.50 - 0.25));
  },
  frame(t) {
    const angle = fullTurn * t / duration;
    const yaw = Math.sin(angle - 0.18);
    const lift = Math.sin(angle - 0.70);
    card.rotation.set(8 * degrees * Math.sin(angle + 0.65), 28 * degrees * yaw, 1.1 * degrees * Math.sin(angle + 0.10));
    card.position.y = cardCenterY + 0.045 * lift;
    shadow.position.set(-0.055 * yaw, shadowY + 0.016 * lift, -0.65);
    shadow.material.opacity = 0.88 - 0.09 * lift;
  }
};
