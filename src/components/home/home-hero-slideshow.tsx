"use client";

import Image, { type StaticImageData } from "next/image";
import styles from "./home-hero-slideshow.module.css";
import { useCallback, useEffect, useRef, useState } from "react";

type HomeHeroSlide = {
  district: string;
  asset: string;
  src: StaticImageData;
};

/**
 * The homepage hero uses six photographs in a CSS cross-fade. Putting all six
 * images in the initial document caused the browser to request every slide at
 * once, even though only Girne is visible initially. On a constrained mobile
 * connection those requests compete with the LCP image.
 *
 * Render the first image alone, then append each next image only after the
 * previous one has loaded. Keep the CSS cycle paused until every slide is ready
 * so the existing timings and cross-fade remain aligned and no visitor sees an
 * empty frame while later photos load. Reduced-motion visitors only receive the
 * first still image; the other five are not downloaded.
 */
export function HomeHeroSlideshow({
  slides,
}: {
  slides: readonly HomeHeroSlide[];
}) {
  const [renderedSlideCount, setRenderedSlideCount] = useState(1);
  const [loadedSlideCount, setLoadedSlideCount] = useState(0);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const firstImageRef = useRef<HTMLImageElement | null>(null);
  const loadedSlideIndexes = useRef(new Set<number>());

  const markSlideReady = useCallback(
    (index: number) => {
      if (loadedSlideIndexes.current.has(index)) return;

      loadedSlideIndexes.current.add(index);
      setLoadedSlideCount(loadedSlideIndexes.current.size);

      if (
        index + 1 < slides.length &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        setRenderedSlideCount((current) => Math.max(current, index + 2));
      }
    },
    [slides.length],
  );

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotionPreference = () => setPrefersReducedMotion(mediaQuery.matches);

    updateMotionPreference();
    mediaQuery.addEventListener("change", updateMotionPreference);
    return () => mediaQuery.removeEventListener("change", updateMotionPreference);
  }, []);

  useEffect(() => {
    if (prefersReducedMotion) return;

    const firstImage = firstImageRef.current;
    if (firstImage?.complete && firstImage.naturalWidth > 0) {
      markSlideReady(0);
      // A visitor may change the OS motion preference after the component has
      // already loaded more than one slide. Resume from the loaded set instead
      // of stalling when a previously loaded image fires no second load event.
      const nextVisibleCount = Math.min(
        slides.length,
        Math.max(2, loadedSlideIndexes.current.size + 1),
      );
      setRenderedSlideCount((current) => Math.max(current, nextVisibleCount));
    }
  }, [markSlideReady, prefersReducedMotion, slides.length]);

  const cycleReady =
    prefersReducedMotion || loadedSlideCount === slides.length;

  return (
    <div
      className={`${styles.root} hero-photo`}
      aria-hidden="true"
      data-slides-ready={cycleReady ? "true" : "false"}
    >
      {slides.slice(0, prefersReducedMotion ? 1 : renderedSlideCount).map(
        (slide, index) => (
          <Image
            key={slide.district}
            ref={index === 0 ? firstImageRef : undefined}
            src={slide.src}
            alt=""
            fill
            loading={index === 0 ? "eager" : "lazy"}
            fetchPriority={index === 0 ? "high" : "low"}
            sizes="100vw"
            quality={90}
            className="hero-photo-image home-hero-slide"
            data-home-hero-photo={slide.district}
            data-home-hero-source={slide.asset}
            onLoad={() => markSlideReady(index)}
            onError={() => markSlideReady(index)}
          />
        ),
      )}
    </div>
  );
}
