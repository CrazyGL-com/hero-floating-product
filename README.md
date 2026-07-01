<sub>*Hero made by [@ybouane](https://x.com/ybouane).*</sub>
<p align="center">
  <img src="https://crazygl.com/heroes/hero-floating-product/banner-full.png" alt="Floating Product" width="640">
</p>

# @crazygl/hero-floating-product

A 3D product model drifts and slowly turns in a quiet studio atmosphere. The model wears its own PBR textures; soft dust particles drift through the air around it.

## Demo
[Floating Product](https://crazygl.com/hero/floating-product)

## Install

```bash
npm install @crazygl/hero-floating-product
```

## Usage

```tsx
import FloatingProduct from '@crazygl/hero-floating-product';

export default function Hero() {
  return (
    <FloatingProduct
      heading="Made to be admired."
      productModel="/models/camera.glb"
      environmentImage="/hdri/studio.avif"
      layout="content-left"
    />
  );
}
```

## Customise

- **Layout** — `layout` (centered / content-left / content-right), `positionX`, `positionY`, `dragInertia`.
- **Product** — `productModel` (GLB/GLTF), `productScale`, `spinSpeed`, `hoverAmp`, `parallaxAzimuth`, `parallaxElevation`.
- **Dust** — `dustCount`, `dustSize`, `dustSpeed`, `dustSway`, `dustOpacity`, `dustColor`, `windStrength`.
- **Lighting** — `environmentImage` (HDRI), `envIntensity`, `exposure`, key/fill light colours and intensities.
- **Background** — `transparent`, `bgTopColor`, `bgBottomColor`.

## Best for

- Premium hardware launches and e-commerce hero pages.
- Jewellery, watch and audio-gear brands where the product is the story.
- Studio / showroom product showcases.



This hero is part of [CrazyGL](https://crazygl.com), a collection of production-ready WebGL, canvas, 3D, and typography effects. Every CrazyGL hero ships with an agent-ready `SKILL.md` file that helps developers and coding agents adapt the effect into custom landing pages and interactive experiences.
