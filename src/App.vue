<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import RecipientsModal from './components/modals/RecipientsModal.vue';
import LinksModal from './components/modals/LinksModal.vue';
import QuickPromptModal from './components/modals/QuickPromptModal.vue';
import OnboardingModal from './components/modals/OnboardingModal.vue';
import MobileDisclaimerModal from './components/modals/MobileDisclaimerModal.vue';
import SettingsModal from './components/modals/SettingsModal.vue';
import ReportMessageModal from './components/modals/ReportMessageModal.vue';
import PersistentErrorBar from './components/PersistentErrorBar.vue';
import ToastBanner from './components/ToastBanner.vue';
import WebSocketService from '@/services/ws/WebSocketService';
import { useKonamiEgg } from '@/composables/useKonamiEgg';
import stitchLogo from '@/assets/stitch_logo.png';

const router = useRouter();
const ready = ref(false);
useKonamiEgg();

// More robust height calculation for the entire app
const setAppHeight = () => {
  const doc = document.documentElement;
  doc.style.setProperty('--app-height', `${window.innerHeight}px`);
};

let orientationRaf = 0;
let orientationTimer = null;
const handleOrientationChange = () => {
  setAppHeight();
  if (orientationRaf) cancelAnimationFrame(orientationRaf);
  orientationRaf = requestAnimationFrame(() => {
    orientationRaf = 0;
    setAppHeight();
  });
  if (orientationTimer) clearTimeout(orientationTimer);
  orientationTimer = setTimeout(() => {
    orientationTimer = null;
    setAppHeight();
  }, 150);
};

const activityHandler = () => {
  WebSocketService.maybeActivityReconnect();
};

onMounted(async () => {
  window.addEventListener('resize', setAppHeight);
  window.addEventListener('orientationchange', handleOrientationChange);
  setAppHeight();
  window.addEventListener('mousemove', activityHandler);
  window.addEventListener('keydown', activityHandler);
  window.addEventListener('click', activityHandler);
  window.addEventListener('touchstart', activityHandler);
  try {
    await router.isReady();
  } catch (_) {}
  ready.value = true;
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', setAppHeight);
  window.removeEventListener('orientationchange', handleOrientationChange);
  if (orientationRaf) cancelAnimationFrame(orientationRaf);
  if (orientationTimer) clearTimeout(orientationTimer);
  window.removeEventListener('mousemove', activityHandler);
  window.removeEventListener('keydown', activityHandler);
  window.removeEventListener('click', activityHandler);
  window.removeEventListener('touchstart', activityHandler);
});
</script>

<template>
  <div class="app-canvas shell">
    <main v-if="ready">
      <router-view/>
    </main>

    <Transition name="boot-fade">
      <div v-if="!ready" class="boot app-canvas" role="status" aria-label="Loading Stitch">
        <div class="boot-logo-stage">
          <img class="boot-logo-base" :src="stitchLogo" alt="Stitch" />
          <img class="boot-logo-sheen" :src="stitchLogo" alt="" aria-hidden="true" />
        </div>
      </div>
    </Transition>

    <RecipientsModal />
    <LinksModal />
    <QuickPromptModal />
    <OnboardingModal />
    <SettingsModal />
    <MobileDisclaimerModal />
    <ReportMessageModal />
    <PersistentErrorBar />
    <ToastBanner />
  </div>
</template>

<style>
/* Base application styles */
:root {
  --app-height: 100vh;
  --app-height: 100dvh;
}

html {
  box-sizing: border-box;
}

*, *:before, *:after {
  box-sizing: inherit;
}

html, body {
  margin: 0;
  padding: 0;
  height: var(--app-height);
  overflow: hidden;
  position: fixed;
  width: 100%;
  overscroll-behavior: none;
}

@media (max-width: 768px) {
  /* Keep full-width mobile app UI static (no accidental pinch/double-tap zoom)
     while still allowing horizontal scrolling inside overflow-x: auto children. */
  html, body, #app {
    touch-action: pan-x pan-y;
  }
}

body {
  color: var(--color-text);
  font-family: var(--font-family-base);
}

#app {
  position: relative;
  z-index: 1;
  height: 100%;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

#app > div {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

main {
  flex: 1;
  min-height: 0;
}

.shell {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.boot {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
}

.boot-logo-stage {
  position: relative;
  width: clamp(148px, 28vw, 224px);
  aspect-ratio: 1126 / 618;
  user-select: none;
  transform: translateY(-2vh);
  transition: transform 360ms cubic-bezier(0.22, 1, 0.36, 1);
}

.boot-logo-base,
.boot-logo-sheen {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
  pointer-events: none;
}

.boot-logo-base {
  opacity: 0.3;
  filter: brightness(0.78);
}

.boot-logo-sheen {
  opacity: 1;
  filter: brightness(1.14) drop-shadow(0 0 18px rgba(255, 252, 239, 0.14));
  -webkit-mask-image: linear-gradient(
    106deg,
    rgba(0, 0, 0, 0) 0%,
    rgba(0, 0, 0, 0) 31%,
    rgba(0, 0, 0, 0.45) 42%,
    rgba(0, 0, 0, 1) 50%,
    rgba(0, 0, 0, 0.45) 58%,
    rgba(0, 0, 0, 0) 69%,
    rgba(0, 0, 0, 0) 100%
  );
  mask-image: linear-gradient(
    106deg,
    rgba(0, 0, 0, 0) 0%,
    rgba(0, 0, 0, 0) 31%,
    rgba(0, 0, 0, 0.45) 42%,
    rgba(0, 0, 0, 1) 50%,
    rgba(0, 0, 0, 0.45) 58%,
    rgba(0, 0, 0, 0) 69%,
    rgba(0, 0, 0, 0) 100%
  );
  -webkit-mask-size: 300% 100%;
  mask-size: 300% 100%;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-position: 100% 0%;
  mask-position: 100% 0%;
  animation: stitch-boot-sweep 2.1s cubic-bezier(0.37, 0, 0.63, 1) infinite;
}

@keyframes stitch-boot-sweep {
  0% {
    -webkit-mask-position: 100% 0%;
    mask-position: 100% 0%;
  }
  100% {
    -webkit-mask-position: 0% 0%;
    mask-position: 0% 0%;
  }
}

.boot-fade-leave-active {
  transition: opacity 360ms cubic-bezier(0.22, 1, 0.36, 1);
  pointer-events: none;
}

.boot-fade-leave-to {
  opacity: 0;
}

.boot-fade-leave-to .boot-logo-stage {
  transform: translateY(calc(-2vh - 6px)) scale(0.985);
}

@media (prefers-reduced-motion: reduce) {
  .boot-logo-sheen {
    animation: none;
    -webkit-mask-image: none;
    mask-image: none;
  }
  .boot-logo-base {
    opacity: 0.9;
  }
}
</style>
