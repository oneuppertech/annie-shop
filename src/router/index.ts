import { createRouter, createWebHistory } from 'vue-router'
import LandingPage from '../views/LandingPage.vue'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),

  routes: [
    {
      path: '/',
      name: 'home',
      component: LandingPage
    },
    {
      path: '/admin/login',
      name: 'admin-login',
      component: () => import('@/views/admin/LoginView.vue'),
      meta: { guestOnly: true }
    },
    {
      path: '/admin/inventory',
      component: () => import('@/views/admin/InventoryView.vue'),
      meta: { requiresAdmin: true }
    },
    {
  path: '/custom-request/:token',
  name: 'custom-request-status',
  component: () => import('@/views/CustomRequestStatus.vue'),
  meta: { public: true }
},
  ],
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) {
      return savedPosition
    }

    return {
      top: 0,
      left: 0,
      behavior: 'smooth'
    }
  }
})

export default router
import { useAuthStore } from '@/stores/auth'

router.beforeEach(async (to) => {
  const auth = useAuthStore()
  await auth.init()
  if (to.meta.requiresAdmin && !auth.isAdmin)
    return { name: 'admin-login', query: { redirect: to.fullPath } }
  if (to.meta.guestOnly && auth.isAdmin) return '/admin/inventory'
})
