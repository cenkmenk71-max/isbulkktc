'use client'

import Image, { type StaticImageData } from "next/image";
import { useEffect, useState } from "react";

const homeHeroImageQuality = 75;


type HeroSlide = {
  district: string;
  asset: string;
  src: StaticImageData;
};

export function HomeHeroPhotos({ slides }: { slides: readonly HeroSlide[] }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [nextSlideReady, setNextSlideReady] = useState(false);
  const [hasAdvanced, setHasAdvanced] = useState(false);
  const nextIndex = (activeIndex + 1) % slides.length;

  useEffect(() => {
    if (paused || slides.length < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      setHasAdvanced(true);
      setActiveIndex((current) => (current + 1) % slides.length);
    }, 8_000);
    return () => window.clearInterval(timer);
  }, [paused, slides.length]);

  useEffect(() => {
    // Let the first hero image establish LCP before requesting the upcoming
    // slide. The next image is still ready well before the first 8s transition.
    const timer = window.setTimeout(() => setNextSlideReady(true), 2_000);
    return () => window.clearTimeout(timer);
  }, [slides.length]);

  useEffect(() => {
    const onVisibility = () => setPaused(document.visibilityState !== "visible");
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const visibleSlides = [
    { slide: slides[activeIndex], active: true, key: slides[activeIndex].district },
    ...(nextSlideReady
      ? [{ slide: slides[nextIndex], active: false, key: slides[nextIndex].district }]
      : []),
  ];

  return (
    <div
      className="hero-photo"
      aria-hidden="true"
      onPointerDown={() => setPaused(true)}
      onPointerUp={() => setPaused(false)}
      onPointerCancel={() => setPaused(false)}
      onTouchStart={() => setPaused(true)}
      onTouchEnd={() => setPaused(false)}
    >
      {visibleSlides.map(({ slide, active, key }) => (
        <Image
          key={key}
          src={slide.src}
          alt=""
          fill
          loading={active ? "eager" : "lazy"}
          fetchPriority={active ? "high" : "low"}
          sizes="100vw"
          quality={homeHeroImageQuality}
          className={`hero-photo-image home-hero-slide${active ? " is-active" : " is-next"}${active && !hasAdvanced ? " is-initial" : ""}`}
          data-home-hero-photo={slide.district}
          data-home-hero-source={slide.asset}
        />
      ))}
    </div>
  );
}
