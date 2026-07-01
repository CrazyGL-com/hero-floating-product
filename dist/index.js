import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import * as React from 'react';
import CrazyGLWrapper, { useContent, useHeroAnimationFrame, useHeroReady, createDeterministicRandom, } from '@crazygl/core';
import metadata from './metadata.json';
import './style.css';
function parseHex(hex) {
    const h = hex.replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const n = parseInt(full, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
const MAX_DUST = 1500;
function FloatingProductHero(props) {
    const { size, input, seed, reducedMotion, layout = 'content-left', productModel = 'https://crazygl.com/samples/camera.glb', productScale = 1, spinSpeed = 0.55, hoverAmp = 0.04, parallaxAzimuth = 5, parallaxElevation = 3, positionX = -0.2, positionY = 0, dragInertia = 0.25, dustCount = 900, dustSize = 0.022, dustSpeed = 0.18, dustSway = 0.35, dustOpacity = 0.65, dustColor = '#f3ecd9', windStrength = 0.5, environmentImage = 'https://crazygl.com/samples/hdri1.avif', envIntensity = 1.0, exposure = 1.0, keyLightColor = '#fff4dc', keyLightIntensity = 1.4, fillLightColor = '#9bb4d0', fillLightIntensity = 0.55, transparent = false, bgTopColor = '#1a1814', bgBottomColor = '#070504', } = props;
    const content = useContent(props);
    const [assetsReady, setAssetsReady] = React.useState(false);
    useHeroReady(props, { until: assetsReady });
    const canvasRef = React.useRef(null);
    const [threeReady, setThreeReady] = React.useState(false);
    const stateRef = React.useRef({
        ready: false,
        THREE: null,
        gltfLoaderPromise: null,
        renderer: null,
        scene: null,
        camera: null,
        pmrem: null,
        envMap: null,
        productGroup: null,
        productKey: '',
        envKey: '',
        bgPlane: null,
        bgMat: null,
        keyLight: null,
        hemiLight: null,
        dust: null, // THREE.Points
        dustData: null, // Float32Array — per-mote home position + phase + sway-seed
        dustAttr: null, // BufferAttribute for positions
        dustOpacityAttr: null, // BufferAttribute for per-vertex alpha
        // Smoothed pointer
        pointerX: 0,
        pointerY: 0,
        // Cached for pointer-wind dust
        windWorldX: 0,
        windWorldY: 0,
        windStrengthActive: 0,
        // Drag-spin state — same shape as product-pedestal so the patterns
        // stay parallel and the UX matches.
        dragging: false,
        dragYaw: 0,
        dragVelocity: 0,
        dragLastX: 0,
        dragLastT: 0,
        dragInertiaUntil: 0,
        turntablePhase: undefined,
    });
    // World-space horizontal offset for the product (so it doesn't sit
    // behind the heading). 'content-left' = the heading sits on the LEFT,
    // so the product is shoved to the RIGHT (+offsetX); vice versa for
    // content-right. Same convention + magnitude as product-pedestal so the
    // two heroes feel symmetric when toggled.
    const offsetX = layout === 'content-left' ? 1.0 : layout === 'content-right' ? -1.0 : 0.0;
    /* ── Three.js init ───────────────────────────────────────────────── */
    React.useEffect(() => {
        let cancelled = false;
        const canvas = canvasRef.current;
        if (!canvas)
            return;
        const state = stateRef.current;
        // Kick off BOTH dynamic imports in parallel up-front. The GLB loader
        // effect (which only runs after threeReady) reuses this same in-flight
        // promise instead of starting a fresh sequential import — so the
        // GLTFLoader module download overlaps three.js init.
        const threePromise = import('three');
        state.gltfLoaderPromise = import('three/examples/jsm/loaders/GLTFLoader.js');
        // Swallow rejections here so an unhandled rejection isn't logged twice;
        // the awaiting consumer handles/reports the error.
        state.gltfLoaderPromise.catch(() => { });
        (async () => {
            let THREE;
            try {
                THREE = await threePromise;
            }
            catch (err) {
                console.error('[floating-product] three import failed:', err);
                return;
            }
            if (cancelled)
                return;
            state.THREE = THREE;
            const renderer = new THREE.WebGLRenderer({
                canvas,
                antialias: true,
                alpha: true,
                premultipliedAlpha: false,
                powerPreference: 'high-performance',
            });
            renderer.outputColorSpace = THREE.SRGBColorSpace;
            renderer.toneMapping = THREE.ACESFilmicToneMapping;
            renderer.toneMappingExposure = 1.0;
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
            renderer.shadowMap.enabled = false;
            state.renderer = renderer;
            const scene = new THREE.Scene();
            scene.background = null;
            state.scene = scene;
            // 30° FOV at distance 4.0 — flatters product silhouettes.
            const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.05, 50);
            camera.position.set(0, 0.25, 4.0);
            camera.lookAt(0, 0, 0);
            state.camera = camera;
            // Directional key light — warm, upper-right, simulates a studio
            // softbox.
            const keyLight = new THREE.DirectionalLight(0xfff4dc, 1.4);
            keyLight.position.set(2.4, 2.8, 2.0);
            scene.add(keyLight);
            state.keyLight = keyLight;
            // Hemisphere fill — cool sky, warm ground. Cheap "studio cyc"
            // fill so shadow side is never inky.
            const hemi = new THREE.HemisphereLight(0x9bb4d0, 0x2a1f15, 0.55);
            scene.add(hemi);
            state.hemiLight = hemi;
            state.pmrem = new THREE.PMREMGenerator(renderer);
            state.pmrem.compileEquirectangularShader();
            // Background gradient quad — full-bleed, slight vignette via the
            // shader.
            const bgGeom = new THREE.PlaneGeometry(50, 30);
            const bgMat = new THREE.ShaderMaterial({
                uniforms: {
                    u_top: { value: new THREE.Color(0x1a1814) },
                    u_bot: { value: new THREE.Color(0x070504) },
                },
                vertexShader: `
					varying vec2 vUv;
					void main() {
						vUv = uv;
						gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
					}
				`,
                fragmentShader: `
					precision highp float;
					varying vec2 vUv;
					uniform vec3 u_top;
					uniform vec3 u_bot;
					void main() {
						// Top→bottom radial-ish gradient + circular vignette to
						// frame the product.
						float t = clamp(vUv.y, 0.0, 1.0);
						vec3 col = mix(u_bot, u_top, smoothstep(0.0, 1.0, t));
						vec2 c = vUv - 0.5;
						float v = 1.0 - smoothstep(0.40, 0.95, length(c) * 1.25);
						col *= mix(0.55, 1.0, v);
						gl_FragColor = vec4(col, 1.0);
					}
				`,
                depthWrite: false,
                depthTest: false,
                side: THREE.DoubleSide,
            });
            const bgPlane = new THREE.Mesh(bgGeom, bgMat);
            bgPlane.position.set(0, 0, -10);
            bgPlane.renderOrder = -1000;
            scene.add(bgPlane);
            state.bgPlane = bgPlane;
            state.bgMat = bgMat;
            // ── Dust particles ─────────────────────────────────────────
            // Allocated once at MAX_DUST. Per-frame we only update the
            // position attribute. Deterministic positions seeded by
            // `seed`. Alpha (per-vertex) bakes in a soft random opacity
            // for richness.
            const rngSeed = typeof seed === 'number' ? seed : 1;
            const rng = createDeterministicRandom(rngSeed);
            const dustGeom = new THREE.BufferGeometry();
            const dustPos = new Float32Array(MAX_DUST * 3);
            const dustAlpha = new Float32Array(MAX_DUST);
            // dustData layout per mote (8 floats):
            //   homeX, homeY, homeZ, phaseY, swayAmp, swayFreq, swaySeed, depthFade
            const dustData = new Float32Array(MAX_DUST * 8);
            for (let i = 0; i < MAX_DUST; i++) {
                // Spawn volume — wide & tall around the product:
                //   x: ±2.4 (so it spans the wider canvas), y: ±1.4,
                //   z: -1.2..+1.6 (behind & in front; foreground motes
                //   feel real because they're allowed close to camera).
                const hx = rng.range(-2.4, 2.4);
                const hy = rng.range(-1.4, 1.4);
                const hz = rng.range(-1.2, 1.6);
                dustData[i * 8 + 0] = hx;
                dustData[i * 8 + 1] = hy;
                dustData[i * 8 + 2] = hz;
                dustData[i * 8 + 3] = rng.range(0, 6.2831); // phase along Y drift
                dustData[i * 8 + 4] = rng.range(0.5, 2.0); // sway amp (× dustSway)
                dustData[i * 8 + 5] = rng.range(0.4, 1.2); // sway freq
                dustData[i * 8 + 6] = rng.range(0, 6.2831); // sway seed
                // Depth fade: motes further back are smaller / dimmer to
                // fake atmospheric perspective (Beer-Lambert-ish).
                const depth01 = (hz + 1.2) / 2.8; // 0 (back) → 1 (front)
                dustData[i * 8 + 7] = 0.45 + 0.55 * depth01;
                dustPos[i * 3 + 0] = hx;
                dustPos[i * 3 + 1] = hy;
                dustPos[i * 3 + 2] = hz;
                // Per-mote random alpha for sparkle variation.
                dustAlpha[i] = rng.range(0.3, 1.0) * dustData[i * 8 + 7];
            }
            const posAttr = new THREE.BufferAttribute(dustPos, 3);
            const alphaAttr = new THREE.BufferAttribute(dustAlpha, 1);
            dustGeom.setAttribute('position', posAttr);
            dustGeom.setAttribute('aAlpha', alphaAttr);
            dustGeom.setDrawRange(0, Math.min(MAX_DUST, Math.max(0, dustCount | 0)));
            // Soft glow sprite for each mote.
            const dustCv = document.createElement('canvas');
            dustCv.width = dustCv.height = 64;
            const dctx = dustCv.getContext('2d');
            const dg = dctx.createRadialGradient(32, 32, 0, 32, 32, 32);
            dg.addColorStop(0.0, 'rgba(255,255,255,1)');
            dg.addColorStop(0.35, 'rgba(255,255,255,0.55)');
            dg.addColorStop(1.0, 'rgba(255,255,255,0)');
            dctx.fillStyle = dg;
            dctx.fillRect(0, 0, 64, 64);
            const dustTex = new THREE.CanvasTexture(dustCv);
            // Custom shader so we can use per-vertex alpha + opacity uniform.
            const dustMat = new THREE.ShaderMaterial({
                uniforms: {
                    u_color: { value: new THREE.Color(0xf3ecd9) },
                    u_opacity: { value: dustOpacity },
                    u_size: { value: dustSize },
                    u_map: { value: dustTex },
                    u_pxRatio: { value: renderer.getPixelRatio() },
                },
                vertexShader: `
					attribute float aAlpha;
					varying float vA;
					uniform float u_size;
					uniform float u_pxRatio;
					void main() {
						vA = aAlpha;
						vec4 mv = modelViewMatrix * vec4(position, 1.0);
						gl_Position = projectionMatrix * mv;
						// Size attenuation: more depth → smaller. 350.0 maps
						// our world-space sizes to screen pixels at the
						// renderer's resolution / pixel ratio.
						float zd = max(0.05, -mv.z);
						gl_PointSize = u_size * 350.0 * u_pxRatio / zd;
					}
				`,
                fragmentShader: `
					precision highp float;
					uniform vec3 u_color;
					uniform float u_opacity;
					uniform sampler2D u_map;
					varying float vA;
					void main() {
						vec4 t = texture2D(u_map, gl_PointCoord);
						float a = t.a * vA * u_opacity;
						if (a < 0.002) discard;
						gl_FragColor = vec4(u_color, a);
					}
				`,
                transparent: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
            });
            const dust = new THREE.Points(dustGeom, dustMat);
            dust.frustumCulled = false;
            scene.add(dust);
            state.dust = dust;
            state.dustData = dustData;
            state.dustAttr = posAttr;
            state.dustOpacityAttr = alphaAttr;
            state.ready = true;
            setThreeReady(true);
        })();
        return () => {
            cancelled = true;
            const state = stateRef.current;
            if (state.envMap)
                state.envMap.dispose?.();
            if (state.pmrem)
                state.pmrem.dispose?.();
            if (state.renderer)
                state.renderer.dispose?.();
            state.ready = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    /* ── Env HDRI loader ─────────────────────────────────────────────── */
    React.useEffect(() => {
        const state = stateRef.current;
        if (!state.ready)
            return;
        const THREE = state.THREE;
        if (!environmentImage) {
            state.scene.environment = null;
            return;
        }
        if (state.envKey === environmentImage)
            return;
        state.envKey = environmentImage;
        const loader = new THREE.TextureLoader();
        loader.setCrossOrigin?.('anonymous');
        loader.load(environmentImage, (tex) => {
            tex.mapping = THREE.EquirectangularReflectionMapping;
            tex.colorSpace = THREE.SRGBColorSpace;
            const env = state.pmrem.fromEquirectangular(tex).texture;
            tex.dispose();
            if (state.envMap)
                state.envMap.dispose?.();
            state.envMap = env;
            state.scene.environment = env;
            applyEnvIntensity(state, envIntensity);
        }, undefined, (err) => { console.error('[floating-product] env load failed:', err); });
    }, [environmentImage, envIntensity, threeReady]);
    /* ── Product GLB loader — preserves authored materials ──────────── */
    React.useEffect(() => {
        const state = stateRef.current;
        if (!state.ready)
            return;
        let cancelled = false;
        loadModel();
        return () => { cancelled = true; };
        async function loadModel() {
            if (state.productKey === productModel)
                return;
            state.productKey = productModel;
            const THREE = state.THREE;
            if (!productModel) {
                if (state.productGroup) {
                    state.scene.remove(state.productGroup);
                    state.productGroup = null;
                }
                setAssetsReady(true);
                return;
            }
            let GLTFLoader;
            try {
                // Reuse the import kicked off in the init effect (in parallel
                // with three.js) — falls back to a fresh import if absent.
                const mod = await (state.gltfLoaderPromise ?? import('three/examples/jsm/loaders/GLTFLoader.js'));
                GLTFLoader = mod.GLTFLoader;
            }
            catch (err) {
                console.error('[floating-product] GLTFLoader import failed:', err);
                setAssetsReady(true);
                return;
            }
            if (cancelled)
                return;
            const loader = new GLTFLoader();
            loader.load(productModel, (gltf) => {
                if (cancelled)
                    return;
                if (state.productGroup)
                    state.scene.remove(state.productGroup);
                const group = new THREE.Group();
                group.add(gltf.scene);
                const bbox = new THREE.Box3().setFromObject(gltf.scene);
                const sizeV = new THREE.Vector3();
                bbox.getSize(sizeV);
                const center = new THREE.Vector3();
                bbox.getCenter(center);
                const maxDim = Math.max(sizeV.x, sizeV.y, sizeV.z) || 1;
                // Fit so maxDim ≈ 1.4 — fills the framing nicely.
                const fitScale = 1.4 / maxDim;
                gltf.scene.position.set(-center.x * fitScale, -center.y * fitScale, -center.z * fitScale);
                gltf.scene.scale.setScalar(fitScale);
                // DO NOT override materials — just flag textures correctly
                // and apply env intensity. The artist's PBR maps are what
                // the user wants to see.
                gltf.scene.traverse((node) => {
                    if (node.isMesh && node.material) {
                        node.castShadow = false;
                        node.receiveShadow = false;
                        const mats = Array.isArray(node.material) ? node.material : [node.material];
                        for (const m of mats) {
                            // Make sure base/emissive maps are tagged as sRGB
                            // (GLTFLoader does this already; safe to re-assert).
                            if (m.map && m.map.colorSpace !== THREE.SRGBColorSpace) {
                                m.map.colorSpace = THREE.SRGBColorSpace;
                            }
                            if (m.emissiveMap && m.emissiveMap.colorSpace !== THREE.SRGBColorSpace) {
                                m.emissiveMap.colorSpace = THREE.SRGBColorSpace;
                            }
                            if ('envMapIntensity' in m) {
                                m.envMapIntensity = envIntensity;
                            }
                            m.needsUpdate = true;
                        }
                    }
                });
                state.scene.add(group);
                state.productGroup = group;
                setAssetsReady(true);
            }, undefined, (err) => {
                console.error('[floating-product] GLB load failed:', err);
                setAssetsReady(true);
            });
        }
    }, [productModel, threeReady]);
    /* ── Update non-rebuild uniforms ─────────────────────────────────── */
    React.useEffect(() => {
        const state = stateRef.current;
        if (!state.ready)
            return;
        const [btR, btG, btB] = parseHex(bgTopColor);
        const [bbR, bbG, bbB] = parseHex(bgBottomColor);
        state.bgMat.uniforms.u_top.value.setRGB(btR, btG, btB);
        state.bgMat.uniforms.u_bot.value.setRGB(bbR, bbG, bbB);
        state.bgPlane.visible = !transparent;
        state.keyLight.color.setRGB(...parseHex(keyLightColor));
        state.keyLight.intensity = keyLightIntensity;
        state.hemiLight.color.setRGB(...parseHex(fillLightColor));
        state.hemiLight.intensity = fillLightIntensity;
        state.renderer.toneMappingExposure = exposure;
        state.renderer.setClearColor(0x000000, 0);
        // Dust uniforms
        if (state.dust) {
            state.dust.material.uniforms.u_color.value.setRGB(...parseHex(dustColor));
            state.dust.material.uniforms.u_opacity.value = dustOpacity;
            state.dust.material.uniforms.u_size.value = dustSize;
            state.dust.geometry.setDrawRange(0, Math.min(MAX_DUST, Math.max(0, dustCount | 0)));
        }
        applyEnvIntensity(state, envIntensity);
    }, [threeReady, bgTopColor, bgBottomColor, transparent,
        keyLightColor, keyLightIntensity, fillLightColor, fillLightIntensity,
        exposure, envIntensity, dustColor, dustOpacity, dustSize, dustCount]);
    /* ── Click-and-drag spin ─────────────────────────────────────────── */
    // Mirrors product-pedestal: horizontal drag on the hero root rotates
    // the product around Y, with exponential inertia decay over ~1s. While
    // dragging or coasting we suppress the auto-turntable so the model only
    // follows the user; once inertia settles, the auto-turntable resumes
    // from the dragged angle (no snap).
    React.useEffect(() => {
        const el = props.rootRef?.current;
        if (!el)
            return;
        const state = stateRef.current;
        const onDown = (e) => {
            if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse')
                return;
            state.dragging = true;
            state.dragVelocity = 0;
            state.dragLastX = e.clientX;
            state.dragLastT = (typeof performance !== 'undefined' ? performance.now() : Date.now());
            try {
                e.target?.setPointerCapture?.(e.pointerId);
            }
            catch (_) { /* noop */ }
        };
        const onMove = (e) => {
            if (!state.dragging)
                return;
            const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
            const dx = e.clientX - state.dragLastX;
            const dt = Math.max(1, now - state.dragLastT);
            const w = el.getBoundingClientRect().width || 1;
            // Sensitivity: full element-width drag ≈ one revolution.
            const dyaw = (dx / w) * Math.PI * 2;
            state.dragYaw += dyaw;
            state.dragVelocity = (dyaw / dt) * 1000;
            state.dragLastX = e.clientX;
            state.dragLastT = now;
        };
        const onUp = (e) => {
            if (!state.dragging)
                return;
            state.dragging = false;
            try {
                e.target?.releasePointerCapture?.(e.pointerId);
            }
            catch (_) { /* noop */ }
            state.dragInertiaUntil = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 1000;
        };
        el.addEventListener('pointerdown', onDown);
        el.addEventListener('pointermove', onMove);
        el.addEventListener('pointerup', onUp);
        el.addEventListener('pointercancel', onUp);
        const prevCursor = el.style.cursor;
        el.style.cursor = 'grab';
        const prevTouchAction = el.style.touchAction;
        el.style.touchAction = 'none';
        return () => {
            el.removeEventListener('pointerdown', onDown);
            el.removeEventListener('pointermove', onMove);
            el.removeEventListener('pointerup', onUp);
            el.removeEventListener('pointercancel', onUp);
            el.style.cursor = prevCursor;
            el.style.touchAction = prevTouchAction;
        };
    }, [props.rootRef]);
    /* ── Resize ──────────────────────────────────────────────────────── */
    React.useEffect(() => {
        const state = stateRef.current;
        if (!state.ready)
            return;
        const w = Math.max(2, size.width || (canvasRef.current?.parentElement?.clientWidth ?? 1440));
        const h = Math.max(2, size.height || (canvasRef.current?.parentElement?.clientHeight ?? 760));
        state.renderer.setSize(w, h, false);
        state.camera.aspect = w / h;
        state.camera.updateProjectionMatrix();
        if (state.dust) {
            state.dust.material.uniforms.u_pxRatio.value = state.renderer.getPixelRatio();
        }
    }, [size.width, size.height, threeReady]);
    /* ── Animation loop ─────────────────────────────────────────────── */
    const spinEff = reducedMotion ? 0 : spinSpeed;
    const dustSpeedEff = reducedMotion ? 0 : dustSpeed;
    useHeroAnimationFrame(props.rootRef, ({ elapsed, delta }) => {
        const state = stateRef.current;
        if (!state.ready)
            return;
        const THREE = state.THREE;
        // Pointer parallax — smoothed.
        const ix = input?.x ?? 0.5;
        const iy = input?.y ?? 0.5;
        const active = !!input?.active;
        const targetPX = (ix - 0.5) * 2; // -1..+1
        const targetPY = (iy - 0.5) * 2;
        state.pointerX += (targetPX - state.pointerX) * 0.06;
        state.pointerY += (targetPY - state.pointerY) * 0.06;
        // Total world-space X/Y offset for the product = layout preset +
        // per-axis user nudges. Same convention as product-pedestal.
        const totalX = offsetX + positionX;
        const totalY = positionY;
        // Camera orbit around the WORLD ORIGIN (NOT the product) — so the
        // product translation (totalX, totalY, 0) actually shifts the model
        // within the frame instead of being chased by the camera. This
        // mirrors product-pedestal's pattern: model translates in world,
        // camera orbits the origin, model+pedestal "moves around" the
        // fixed frame the user sees.
        const az = state.pointerX * (parallaxAzimuth * Math.PI / 180);
        const el = -state.pointerY * (parallaxElevation * Math.PI / 180); // flip Y
        const camDist = 4.0;
        const cx = Math.sin(az) * Math.cos(el) * camDist;
        const cy = 0.25 + Math.sin(el) * camDist;
        const cz = Math.cos(az) * Math.cos(el) * camDist;
        state.camera.position.set(cx, cy, cz);
        state.camera.lookAt(0, 0, 0);
        // Drag-spin: integrate post-release inertia, then exponentially decay.
        const nowMs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        const inertiaActive = !state.dragging && nowMs < state.dragInertiaUntil;
        if (inertiaActive) {
            state.dragYaw += state.dragVelocity * delta;
            const decayPerSec = 1.0 / Math.max(0.05, dragInertia);
            state.dragVelocity *= Math.exp(-decayPerSec * delta);
            if (Math.abs(state.dragVelocity) < 0.002)
                state.dragVelocity = 0;
        }
        else if (!state.dragging) {
            state.dragVelocity = 0;
        }
        // Product transform — slow turntable + hover, with drag-spin folded in.
        if (state.productGroup) {
            if (state.turntablePhase === undefined) {
                // Initial poster pose — a flattering 3/4 angle.
                state.turntablePhase = -spinEff * 4.5 + 0.5;
            }
            if (!state.dragging && !inertiaActive && Math.abs(state.dragYaw) > 1e-6) {
                // Inertia spent → fold dragYaw into turntable phase, reset.
                state.turntablePhase = state.turntablePhase + state.dragYaw - spinEff * delta;
                state.dragYaw = 0;
            }
            if (state.dragging || inertiaActive) {
                // User in control. Don't advance auto-turntable.
                state.productGroup.rotation.y = state.turntablePhase + state.dragYaw;
            }
            else {
                state.turntablePhase += spinEff * delta;
                state.productGroup.rotation.y = state.turntablePhase;
            }
            state.productGroup.position.set(totalX, totalY + Math.sin(elapsed * 0.8) * hoverAmp, 0);
            state.productGroup.rotation.x = -0.08;
            state.productGroup.scale.setScalar(productScale);
        }
        // ── Dust ───────────────────────────────────────────────────
        // Each mote drifts upward, wraps when above the volume, with a
        // horizontal sway and a pointer-wind push.
        // Wind: project pointer to world-space at z≈0 plane and push
        // dust radially in XY when the pointer is active.
        const targetWX = state.pointerX * 1.6 + totalX;
        const targetWY = -state.pointerY * 1.0 + totalY;
        state.windWorldX += (targetWX - state.windWorldX) * 0.08;
        state.windWorldY += (targetWY - state.windWorldY) * 0.08;
        const targetWindS = active ? 1.0 : 0.0;
        state.windStrengthActive += (targetWindS - state.windStrengthActive) * 0.05;
        if (state.dust) {
            const count = state.dust.geometry.drawRange.count;
            const pos = state.dustAttr.array;
            const data = state.dustData;
            const windS = windStrength * state.windStrengthActive;
            const windR = 0.9; // radius of push around cursor in XY
            const ySpan = 2.8; // matches spawn volume height
            const yMin = -1.4;
            for (let i = 0; i < count; i++) {
                const o = i * 8;
                const hx = data[o];
                const hy = data[o + 1];
                const hz = data[o + 2];
                const phaseY = data[o + 3];
                const swayAmp = data[o + 4] * dustSway;
                const swayFreq = data[o + 5];
                const swaySeed = data[o + 6];
                // Upward drift; wrap modulo ySpan so motes loop seamlessly.
                const dy = ((elapsed * dustSpeedEff) + phaseY) % ySpan;
                let y = hy + dy;
                if (y > yMin + ySpan)
                    y -= ySpan;
                // Horizontal sway — sin networks at two timescales so it
                // doesn't feel mechanical.
                const sw = Math.sin(elapsed * 0.7 * swayFreq + swaySeed) * swayAmp * 0.35
                    + Math.sin(elapsed * 0.25 * swayFreq + swaySeed * 1.7) * swayAmp * 0.18;
                let x = hx + sw;
                let z = hz;
                // Pointer-wind push: dust within windR of the cursor in XY
                // gets pushed radially outward. Falloff smoothstep.
                if (windS > 0.01) {
                    const ddx = x - state.windWorldX;
                    const ddy = y - state.windWorldY;
                    const dd = Math.sqrt(ddx * ddx + ddy * ddy) + 1e-4;
                    if (dd < windR) {
                        const push = (1 - dd / windR) * (1 - dd / windR) * windS * 0.45;
                        x += (ddx / dd) * push;
                        y += (ddy / dd) * push;
                    }
                }
                const p = i * 3;
                pos[p] = x;
                pos[p + 1] = y;
                pos[p + 2] = z;
            }
            state.dustAttr.needsUpdate = true;
        }
        state.renderer.render(state.scene, state.camera);
    });
    const contentAlign = layout === 'centered'
        ? { justifyContent: 'center', textAlign: 'center', alignItems: 'center', padding: '0 8vw' }
        : layout === 'content-left'
            ? { justifyContent: 'flex-start', textAlign: 'left', padding: '0 0 0 8vw' }
            : { justifyContent: 'flex-end', textAlign: 'right', padding: '0 8vw 0 0' };
    return (_jsxs(_Fragment, { children: [_jsx("crazygl-stage", { style: { position: 'absolute', inset: 0, zIndex: 0, overflow: 'hidden' }, children: _jsx("canvas", { ref: canvasRef, className: "crazygl-floating-canvas", "aria-hidden": "true" }) }), environmentImage ? (_jsx("img", { src: environmentImage, alt: "", "aria-hidden": "true", decoding: "async", width: 1, height: 1, style: {
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: 1,
                    height: 1,
                    opacity: 0,
                    visibility: 'hidden',
                    pointerEvents: 'none',
                } })) : null, _jsx("crazygl-content", { style: {
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    zIndex: 1,
                    pointerEvents: 'none',
                    ...contentAlign,
                }, children: _jsx("div", { className: "crazygl-floating-content", children: content.node }) })] }));
}
function applyEnvIntensity(state, intensity) {
    if (!state || !state.productGroup)
        return;
    state.productGroup.traverse((node) => {
        if (node.isMesh && node.material) {
            const mats = Array.isArray(node.material) ? node.material : [node.material];
            for (const m of mats) {
                if ('envMapIntensity' in m)
                    m.envMapIntensity = intensity;
            }
        }
    });
}
export default function FloatingProduct(props) {
    return _jsx(CrazyGLWrapper, { hero: FloatingProductHero, metadata: metadata, ...props });
}
export { metadata };
