import { createRouter, createWebHistory } from 'vue-router';

// Import components
import ThreadView from './views/app_views/ThreadView.vue';
import NewThreadView from './views/app_views/NewThreadView.vue';
import GraphView from './views/app_views/GraphView.vue';
import SearchView from './views/app_views/SearchView.vue';
import ChannelsView from './views/app_views/ChannelsView.vue';
import MessageListView from './views/app_views/MessageListView.vue';
import PasswordResetView from './views/app_views/PasswordResetView.vue';
import SurveyView from './views/app_views/SurveyView.vue';
import ImportView from './views/app_views/ImportView.vue';
import AdminMetricsView from './views/app_views/AdminMetricsView.vue';
import AdminAdmissionsView from './views/app_views/AdminAdmissionsView.vue';
import AdminReportsView from './views/app_views/AdminReportsView.vue';
import store from './store';
import { P } from './auth/constants.js';
import { captureThreadSnapshot } from './utils/threadNavigation.js';

import StitchPlaygroundView from './views/app_views/StitchPlaygroundView.vue';

const MARKETING_ORIGIN = 'https://stitch.fyi';
const MARKETING_REDIRECTS = {
  '/home': `${MARKETING_ORIGIN}/`,
  '/about': `${MARKETING_ORIGIN}/about.html`,
  '/terms': `${MARKETING_ORIGIN}/legal.html`,
  '/legal': `${MARKETING_ORIGIN}/legal.html`,
  '/bots': `${MARKETING_ORIGIN}/platform.html#hosted-models`,
  '/models': `${MARKETING_ORIGIN}/platform.html#hosted-models`,
  '/how': `${MARKETING_ORIGIN}/platform.html`,
  '/features': `${MARKETING_ORIGIN}/platform.html`,
  '/architecture': `${MARKETING_ORIGIN}/platform.html`,
  '/chats': `${MARKETING_ORIGIN}/platform.html`,
  '/pricing': `${MARKETING_ORIGIN}/pricing.html`,
  '/roadmap': `${MARKETING_ORIGIN}/about.html#roadmap`,
  '/join': `${MARKETING_ORIGIN}/join.html`,
  '/contact': `${MARKETING_ORIGIN}/contact.html`,
};

function rootPath(to) {
  return {
    path: '/history',
    query: to?.query || {},
    hash: to?.hash || window.location.hash || '',
  };
}

const routes = [
  {
    path: '/mock-stitch',
    name: 'mock-stitch',
    component: StitchPlaygroundView,
    meta: {
      title: 'Stitch Playground'
    }
  },
  {
    path: '/',
    redirect: rootPath
  },
  {
    path: '/register',
    redirect: (to) => ({
      path: '/history',
      query: to.query,
      hash: '#register',
    })
  },
  {
    path: '/search',
    name: 'search',
    component: SearchView
  },
  {
    path: '/import',
    name: 'import',
    component: ImportView,
    meta: {
      title: 'Import Conversation'
    }
  },
  {
    path: '/reset-password',
    name: 'reset-password',
    component: PasswordResetView
  },
  {
    path: '/beta/survey/:week',
    name: 'beta-survey',
    component: SurveyView,
    meta: {
      title: 'Weekly survey'
    }
  },
  {
    path: '/inbox',
    name: 'inbox',
    component: MessageListView,
    props: { mode: 'inbox' }
  },
  {
    path: '/public',
    name: 'public',
    component: MessageListView,
    props: { mode: 'public' }
  },
  {
    path: '/history',
    name: 'history',
    component: MessageListView,
    props: { mode: 'history' }
  },
  {
    path: '/saved',
    name: 'saved', 
    component: MessageListView,
    props: { mode: 'saved' }
  },
  {
    path: '/timeline',
    name: 'timeline',
    component: MessageListView,
    props: { mode: 'timeline' }
  },
  {
    path: '/channels',
    name: 'channels',
    component: ChannelsView
  },
  {
    path: '/admin',
    redirect: '/admin/metrics',
    meta: { requiredPermissions: [P.ADMIN] }
  },
  {
    path: '/admin/metrics',
    name: 'admin-metrics',
    component: AdminMetricsView,
    meta: {
      title: 'Admin – Messages per day',
      requiredPermissions: [P.ADMIN]
    }
  },
  {
    path: '/admin/admissions',
    name: 'admin-admissions',
    component: AdminAdmissionsView,
    meta: {
      title: 'Admin – Admissions',
      requiredPermissions: [P.ADMIN]
    }
  },
  {
    path: '/admin/reports',
    name: 'admin-reports',
    component: AdminReportsView,
    meta: {
      title: 'Admin – Reports',
      requiredPermissions: [P.ADMIN]
    }
  },
  {
    path: '/new-thread',
    name: 'new-thread',
    component: NewThreadView,
    // Add beforeEnter guard to force component refresh
    beforeEnter: (to, from, next) => {
      // If we're coming from the root redirect, proceed normally
      if (from.path === '/') {
        next();
        return;
      }
      // Force a component refresh by adding a timestamp query parameter
      to.query = { ...to.query, _: Date.now() };
      next();
    }
  },
  {
    path: '/messages/:messageId/graph',
    name: 'graph-view',
    component: GraphView
  },
  {
    path: '/messages/:id',
    name: 'message',
    component: ThreadView
  }
];

const router = createRouter({
  history: createWebHistory(),
  routes
});

let lastHistoryPosition = typeof window !== 'undefined' && Number.isInteger(window.history.state?.position)
  ? window.history.state.position
  : null;

// Navigation guard to send marketing paths to stitch.fyi
router.beforeEach(async (to, from, next) => {
  const marketingTarget = MARKETING_REDIRECTS[to.path];
  if (marketingTarget) {
    const targetUrl = to.hash
      ? marketingTarget.split('#')[0] + to.hash
      : marketingTarget;
    window.location.replace(targetUrl);
    return false;
  }

  // Ensure auth is initialized before permission checks
  try {
    if (!store.getters['auth/authReady']) {
      await store.dispatch('auth/initAuth');
    }
  } catch (e) {}

  // Support both legacy scopes and new permissions meta keys
  const requiresAll = to.meta && Array.isArray(to.meta.requiredScopes) ? to.meta.requiredScopes : (to.meta && Array.isArray(to.meta.requiredPermissions) ? to.meta.requiredPermissions : null);
  const requiresAny = to.meta && Array.isArray(to.meta.requiresAnyScopes) ? to.meta.requiresAnyScopes : (to.meta && Array.isArray(to.meta.requiresAnyPermissions) ? to.meta.requiresAnyPermissions : null);

  if (requiresAll && requiresAll.length > 0) {
    const allOk = requiresAll.every(s => store.getters['auth/hasScope'](s));
    if (!allOk) return next({ path: '/history' });
  }
  if (requiresAny && requiresAny.length > 0) {
    const anyOk = store.getters['auth/hasAnyScope'](requiresAny);
    if (!anyOk) return next({ path: '/history' });
  }

  // Sync thread annotation back-stack and contextView on browser back/forward
  const currentPos = typeof window !== 'undefined' && Number.isInteger(window.history.state?.position)
    ? window.history.state.position
    : null;
  const isPopstate = currentPos !== null && lastHistoryPosition !== null && currentPos !== lastHistoryPosition;

  if (isPopstate && to.name === 'message') {
    const snap = store.getters['navigation/getThreadHistorySnapshot'](currentPos);
    if (snap) {
      if (snap.contextView) {
        store.commit('messages/SET_CONTEXT_VIEW', snap.contextView);
      } else {
        store.commit('messages/CLEAR_CONTEXT_VIEW');
      }
      if (Array.isArray(snap.openAnnotationIds) && snap.openAnnotationIds.length > 0) {
        store.commit('navigation/SET_PENDING_OPEN_ANNOTATION_IDS', snap.openAnnotationIds);
      } else {
        store.commit('navigation/CLEAR_PENDING_OPEN_ANNOTATION_IDS');
      }
    }
    if (currentPos < lastHistoryPosition) {
      store.commit('navigation/SYNC_THREAD_BACK_STACK_TO_POSITION', currentPos);
    } else if (currentPos > lastHistoryPosition && from.name === 'message') {
      const fromSnap = store.getters['navigation/getThreadHistorySnapshot'](lastHistoryPosition);
      if (fromSnap) {
        store.commit('navigation/PUSH_THREAD_BACK_ENTRY', fromSnap);
      }
    }
  }

  next();
});

router.afterEach((to) => {
  const currentPos = typeof window !== 'undefined' && Number.isInteger(window.history.state?.position)
    ? window.history.state.position
    : null;
  lastHistoryPosition = currentPos;

  if (to.name === 'message') {
    if (currentPos !== null) {
      const existing = store.getters['navigation/getThreadHistorySnapshot'](currentPos);
      if (!existing || existing.path !== to.fullPath) {
        const pendingOpen = store.getters['navigation/pendingOpenAnnotationIds'];
        const snapshot = captureThreadSnapshot({
          path: to.fullPath,
          contextView: store.state.messages.contextView,
          openAnnotationIds: pendingOpen?.length ? pendingOpen : store.state.messages.openAnnotationIds,
          historyPosition: currentPos,
        });
        if (snapshot) {
          store.commit('navigation/SET_THREAD_HISTORY_SNAPSHOT', {
            position: currentPos,
            snapshot,
          });
        }
      }
    }
  } else if (to.name !== 'graph-view') {
    store.commit('navigation/CLEAR_THREAD_BACK_STACK');
    store.commit('navigation/CLEAR_PENDING_OPEN_ANNOTATION_IDS');
  }
});

export default router; 
