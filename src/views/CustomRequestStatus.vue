<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'

const route = useRoute()
const FN = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/custom-requests-public`
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY

const req = ref(null)
const bank = ref(null)
const timeline = ref([])
const infoRequest = ref('')
const loading = ref(true)
const notFound = ref(false)
const busy = ref(false)
const toast = ref('')
const replyText = ref('')
const copied = ref('')
let poll = null
let toastTimer = null

/* ---------- copy ---------- */
const STATUS = {
  new: { title: 'Request received', text: 'Our team will review your design and measurements shortly.' },
  in_review: { title: 'In review', text: 'We are going through your design and measurements.' },
  needs_info: { title: 'We need a little more from you', text: 'Please reply below so we can keep going.' },
  quoted: { title: 'Your quote is ready', text: 'Review the quote below. Accept it, then pay to confirm your order.' },
  accepted: { title: 'Quote accepted', text: 'Complete payment to confirm your order. Production starts once we receive it.' },
  paid: { title: 'Payment received', text: 'Your order is confirmed. We will contact you to confirm delivery details.' },
  in_production: { title: 'Being made', text: 'Our tailors are working on your outfit.' },
  ready: { title: 'Ready', text: 'Your outfit is finished. We will be in touch about delivery.' },
  completed: { title: 'Completed', text: 'Thank you for choosing Annie Petars.' },
  declined: { title: 'Unable to proceed', text: 'We could not take this request on. You are welcome to send a new one.' },
  cancelled: { title: 'Cancelled', text: 'This request has been cancelled.' }
}
const STEPS = [
  { label: 'Received', icon: 'fa-solid fa-inbox' },
  { label: 'Review', icon: 'fa-solid fa-magnifying-glass' },
  { label: 'Quote', icon: 'fa-solid fa-file-invoice' },
  { label: 'Payment', icon: 'fa-solid fa-credit-card' },
  { label: 'Making', icon: 'fa-solid fa-scissors' },
  { label: 'Ready', icon: 'fa-solid fa-gift' }
]
const CURRENT = { new: 0, in_review: 1, needs_info: 1, quoted: 2, accepted: 3, paid: 4, in_production: 4, ready: 5, completed: 6 }
const REPLY_STATES = ['new', 'in_review', 'needs_info', 'quoted', 'accepted']

/* ---------- derived ---------- */
const status = computed(() => req.value?.status || 'new')
const copy = computed(() => STATUS[status.value] || STATUS.new)
const stopped = computed(() => ['declined', 'cancelled'].includes(status.value))
const currentStep = computed(() => CURRENT[status.value] ?? 0)
const firstName = computed(() => (req.value?.name || '').trim().split(/\s+/)[0] || 'there')
const hasQuote = computed(() => req.value?.quote_kobo != null && ['quoted', 'accepted'].includes(status.value))
const total = computed(() => (req.value?.quote_kobo || 0) + (req.value?.shipping_quote_kobo || 0))
const canAccept = computed(() => status.value === 'quoted' && !req.value?.quote_expired)
const canReply = computed(() => REPLY_STATES.includes(status.value))
const showPay = computed(() => hasQuote.value && !req.value?.quote_expired)

const stepState = (i) => {
  if (stopped.value) return i === 0 ? 'done' : 'off'
  if (i < currentStep.value) return 'done'
  if (i === currentStep.value) return status.value === 'needs_info' ? 'attention' : 'active'
  return 'todo'
}

const feed = computed(() => {
  // the 'Request received' entry is added from created_at below, so skip a duplicate 'new' status event
  const items = timeline.value.filter((e) => !(e.type === 'status' && e.status === 'new')).map((e, i) => {
    if (e.type === 'customer_reply') return { key: 'r' + i, icon: 'fa-solid fa-reply', title: 'You replied', note: e.note, at: e.created_at }
    if (e.type === 'quote') return { key: 'q' + i, icon: 'fa-solid fa-file-invoice', title: 'Quote sent', note: e.note, at: e.created_at }
    if (e.type === 'payment') return { key: 'p' + i, icon: 'fa-solid fa-circle-check', title: 'Payment received, order confirmed', at: e.created_at }
    return { key: 's' + i, icon: 'fa-solid fa-circle-dot', title: STATUS[e.status]?.title || 'Status updated', note: e.note, at: e.created_at }
  })
  if (req.value?.created_at) items.push({ key: 'c', icon: 'fa-solid fa-inbox', title: 'Request received', at: req.value.created_at })
  return items
})

/* ---------- format ---------- */
const naira = (k) => '₦' + ((Number(k) || 0) / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const fmtDate = (d) => (d ? new Date(d.length === 10 ? d + 'T00:00:00' : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '')
const fmtWhen = (d) =>
  new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/* ---------- api ---------- */
async function call(action, extra = {}) {
  const res = await fetch(FN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${ANON}` },
    body: JSON.stringify({ action, token: route.params.token, ...extra })
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const e = new Error(data?.error || data?.message || 'Something went wrong')
    e.status = res.status
    throw e
  }
  return data
}

async function load(silent = false) {
  try {
    const d = await call('get')
    req.value = d.request
    bank.value = d.bank
    timeline.value = d.timeline || []
    infoRequest.value = d.info_request || ''
    notFound.value = false
  } catch (e) {
    if (!silent) notFound.value = e.status === 404 || !req.value
  } finally {
    loading.value = false
  }
}

function say(msg) {
  toast.value = msg
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (toast.value = ''), 3500)
}

async function accept() {
  busy.value = true
  try {
    await call('accept')
    await load(true)
    say('Quote accepted. Complete payment to confirm your order.')
  } catch (e) {
    say(e.message)
  } finally {
    busy.value = false
  }
}

async function sendReply() {
  if (!replyText.value.trim()) return
  busy.value = true
  try {
    await call('reply', { message: replyText.value })
    replyText.value = ''
    await load(true)
    say('Message sent. We will get back to you.')
  } catch (e) {
    say(e.message)
  } finally {
    busy.value = false
  }
}

async function copyText(key, value) {
  try {
    await navigator.clipboard.writeText(String(value))
    copied.value = key
    setTimeout(() => (copied.value = ''), 1800)
  } catch {
    say('Could not copy. Please copy it manually.')
  }
}

const onVisible = () => document.visibilityState === 'visible' && load(true)

onMounted(() => {
  document.title = 'Your custom request | Annie Petars'
  let m = document.querySelector('meta[name="robots"]')
  if (!m) {
    m = document.createElement('meta')
    m.name = 'robots'
    document.head.appendChild(m)
  }
  m.content = 'noindex, nofollow'
  load()
  poll = setInterval(() => load(true), 60000)
  document.addEventListener('visibilitychange', onVisible)
})
onBeforeUnmount(() => {
  clearInterval(poll)
  clearTimeout(toastTimer)
  document.removeEventListener('visibilitychange', onVisible)
})
</script>

<template>
  <div class="ap-status min-h-screen bg-[#FFF7F1] text-[#2A1B16]">
    <!-- top bar -->
    <header class="border-b border-[#FFE6D6] bg-[#FFF7F1]/90 backdrop-blur">
      <div class="mx-auto flex max-w-3xl items-center justify-between px-4 py-4">
        <a href="/" class="font-display text-2xl">Annie Petars</a>
        <span v-if="req" class="rounded-full bg-[#FFE6D6] px-3 py-1 text-xs font-semibold tracking-wide text-[#5A413A]">
          {{ req.request_number }}
        </span>
      </div>
    </header>

    <main class="mx-auto max-w-3xl px-4 pb-24 pt-8">
      <!-- loading skeleton -->
      <div v-if="loading" class="space-y-5" aria-busy="true">
        <div class="skel h-44 rounded-[2rem]"></div>
        <div class="skel h-28 rounded-3xl"></div>
        <div class="skel h-64 rounded-3xl"></div>
      </div>

      <!-- not found -->
      <div v-else-if="notFound" class="rounded-[2rem] bg-white p-10 text-center shadow-xl">
        <span class="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-[#FFE6D6] text-2xl">
          <i class="fa-solid fa-link-slash text-[#E2784A]"></i>
        </span>
        <h1 class="font-display text-3xl">We cannot find that request</h1>
        <p class="mx-auto mt-2 max-w-sm text-[#5A413A]">
          The link may be incomplete. Please open it again from your confirmation email.
        </p>
        <a href="/" class="btn-peach mt-6 inline-flex">Back to the shop</a>
      </div>

      <template v-else-if="req">
        <!-- hero -->
        <section class="ap-hero relative overflow-hidden rounded-[2rem] p-7 shadow-xl md:p-10">
          <p class="text-sm text-[#5A413A]">Hello {{ firstName }},</p>
          <h1 class="font-display mt-1 text-4xl leading-tight md:text-5xl">{{ copy.title }}</h1>
          <p class="mt-3 max-w-xl text-[#5A413A]">{{ copy.text }}</p>

          <dl class="mt-7 grid gap-4 text-sm sm:grid-cols-3">
            <div>
              <dt class="text-[#9B7A6E]">Outfit</dt>
              <dd class="font-semibold">{{ req.outfit_type }}</dd>
            </div>
            <div>
              <dt class="text-[#9B7A6E]">Date needed</dt>
              <dd class="font-semibold">{{ fmtDate(req.needed_by) || 'Not specified' }}</dd>
            </div>
            <div>
              <dt class="text-[#9B7A6E]">Submitted</dt>
              <dd class="font-semibold">{{ fmtDate(req.created_at) }}</dd>
            </div>
          </dl>
        </section>

        <!-- stopped banner -->
        <p v-if="stopped" class="mt-5 rounded-2xl bg-[#FFE0D6] px-5 py-4 text-sm text-[#9A3412]" role="status">
          <i class="fa-solid fa-circle-exclamation mr-2"></i>{{ copy.text }}
        </p>

        <!-- tracker -->
        <section class="mt-6 rounded-3xl bg-white p-6 shadow-sm md:p-8" aria-label="Progress">
          <h2 class="font-display mb-6 text-2xl">Progress</h2>
          <ol class="tracker">
            <li v-for="(s, i) in STEPS" :key="s.label" class="trk" :class="stepState(i)">
              <span class="trk-dot"><i :class="stepState(i) === 'done' ? 'fa-solid fa-check' : s.icon"></i></span>
              <span class="trk-label">{{ s.label }}</span>
            </li>
          </ol>
        </section>

        <!-- reply needed highlight -->
        <section
          v-if="status === 'needs_info' && canReply"
          class="mt-6 rounded-3xl border-2 border-[#F59A6C] bg-white p-6 md:p-8"
        >
          <h2 class="font-display text-2xl">Reply to our team</h2>
          <p class="mt-1 text-sm text-[#5A413A]">Share what we asked for and we will continue straight away.</p>
          <div v-if="infoRequest" class="mt-4 rounded-2xl border-l-4 border-[#F59A6C] bg-[#FFF7F1] px-4 py-3">
            <p class="mb-1 text-xs font-semibold uppercase tracking-wide text-[#9B7A6E]">From our team</p>
            <p class="whitespace-pre-line text-sm text-[#2A1B16]">{{ infoRequest }}</p>
          </div>
          <textarea v-model="replyText" rows="4" maxlength="2000" class="field mt-4" placeholder="Type your reply"></textarea>
          <button class="btn-peach mt-4" :disabled="busy || !replyText.trim()" @click="sendReply">
            <i v-if="busy" class="fa-solid fa-circle-notch fa-spin mr-2"></i>Send reply
          </button>
        </section>

        <!-- quote -->
        <section v-if="hasQuote" class="mt-6 rounded-3xl bg-white p-6 shadow-sm md:p-8">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-display text-2xl">Your quote</h2>
            <span
              v-if="req.quote_expired"
              class="rounded-full bg-[#FFE0D6] px-3 py-1 text-xs font-semibold text-[#9A3412]"
              >Expired</span
            >
            <span v-else-if="req.quote_expires_at" class="text-xs text-[#9B7A6E]"
              >Valid until {{ fmtDate(req.quote_expires_at) }}</span
            >
          </div>

          <div class="mt-5 divide-y divide-[#FFE6D6] rounded-2xl bg-[#FFF7F1] px-5 text-sm">
            <div class="flex justify-between py-3"><span class="text-[#5A413A]">Outfit price</span><span class="font-semibold">{{ naira(req.quote_kobo) }}</span></div>
            <div class="flex justify-between py-3"><span class="text-[#5A413A]">Delivery</span><span class="font-semibold">{{ naira(req.shipping_quote_kobo) }}</span></div>
            <div class="flex justify-between py-4 text-base"><span class="font-semibold">Total</span><span class="font-display text-2xl">{{ naira(total) }}</span></div>
          </div>

          <p v-if="req.agreed_timeline" class="mt-4 text-sm text-[#5A413A]">
            <i class="fa-regular fa-clock mr-2 text-[#E2784A]"></i>{{ req.agreed_timeline }}
          </p>
          <p v-if="req.quote_note" class="mt-3 whitespace-pre-line rounded-2xl border-l-4 border-[#F59A6C] bg-[#FFF7F1] px-4 py-3 text-sm text-[#5A413A]">{{ req.quote_note }}</p>

          <p v-if="req.quote_expired" class="mt-4 text-sm text-[#9A3412]">
            This quote has expired. Send us a message below and we will refresh it.
          </p>

          <button v-if="canAccept" class="btn-peach mt-6 w-full justify-center py-4" :disabled="busy" @click="accept">
            <i v-if="busy" class="fa-solid fa-circle-notch fa-spin mr-2"></i>
            <i v-else class="fa-solid fa-check mr-2"></i>Accept this quote
          </button>
        </section>

        <!-- payment -->
        <section v-if="showPay" class="mt-6 rounded-3xl bg-white p-6 shadow-sm md:p-8">
          <h2 class="font-display text-2xl">Pay to confirm your order</h2>
          <p class="mt-1 text-sm text-[#5A413A]">Your order is confirmed and production starts once payment is received.</p>

          <a
            v-if="req.payment_link"
            :href="req.payment_link"
            target="_blank"
            rel="noopener"
            class="btn-peach mt-5 inline-flex w-full justify-center py-4"
          >
            <i class="fa-solid fa-lock mr-2"></i>Pay {{ naira(total) }} securely
          </a>

          <div v-if="bank" class="mt-6">
            <p class="mb-3 text-sm font-semibold">{{ req.payment_link ? 'Or pay by bank transfer' : 'Pay by bank transfer' }}</p>
            <div class="divide-y divide-[#FFE6D6] rounded-2xl bg-[#FFF7F1] px-5 text-sm">
              <div v-for="row in [
                { k: 'bank', l: 'Bank', v: bank.bank_name },
                { k: 'name', l: 'Account name', v: bank.account_name },
                { k: 'num', l: 'Account number', v: bank.account_number },
                { k: 'ref', l: 'Reference', v: req.request_number }
              ].filter((r) => r.v)" :key="row.k" class="flex items-center justify-between gap-3 py-3">
                <span class="text-[#9B7A6E]">{{ row.l }}</span>
                <span class="flex items-center gap-3 font-semibold">
                  {{ row.v }}
                  <button
                    v-if="['num', 'ref'].includes(row.k)"
                    type="button"
                    class="rounded-full bg-[#FFE6D6] px-3 py-1 text-xs font-semibold hover:bg-[#FFC4A3]"
                    @click="copyText(row.k, row.v)"
                  >
                    {{ copied === row.k ? 'Copied' : 'Copy' }}
                  </button>
                </span>
              </div>
            </div>
            <p class="mt-3 text-xs text-[#9B7A6E]">
              Use {{ req.request_number }} as the transfer reference so we can match your payment. We will update this page when it is confirmed.
            </p>
          </div>
        </section>

        <!-- paid note -->
        <section v-if="req.paid_at" class="mt-6 flex items-start gap-4 rounded-3xl bg-white p-6 shadow-sm">
          <span class="pop flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#FFC4A3]"><i class="fa-solid fa-check"></i></span>
          <div>
            <h2 class="font-display text-xl">Payment received</h2>
            <p class="text-sm text-[#5A413A]">Confirmed on {{ fmtDate(req.paid_at) }}. We will contact you to confirm delivery details.</p>
          </div>
        </section>

        <!-- timeline -->
        <section class="mt-6 rounded-3xl bg-white p-6 shadow-sm md:p-8">
          <h2 class="font-display mb-6 text-2xl">Activity</h2>
          <ol class="feed">
            <li v-for="item in feed" :key="item.key" class="feed-item">
              <span class="feed-dot"><i :class="item.icon"></i></span>
              <div class="pb-6">
                <p class="font-semibold">{{ item.title }}</p>
                <p class="text-xs text-[#9B7A6E]">{{ fmtWhen(item.at) }}</p>
                <p v-if="item.note" class="mt-2 whitespace-pre-line rounded-2xl bg-[#FFF7F1] px-4 py-3 text-sm text-[#5A413A]">{{ item.note }}</p>
              </div>
            </li>
          </ol>
        </section>

        <!-- general message box -->
        <section v-if="canReply && status !== 'needs_info'" class="mt-6 rounded-3xl bg-white p-6 shadow-sm md:p-8">
          <h2 class="font-display text-2xl">Message our team</h2>
          <p class="mt-1 text-sm text-[#5A413A]">Questions about your quote or design? Send us a note.</p>
          <textarea v-model="replyText" rows="3" maxlength="2000" class="field mt-4" placeholder="Type your message"></textarea>
          <button class="btn-peach mt-4" :disabled="busy || !replyText.trim()" @click="sendReply">
            <i v-if="busy" class="fa-solid fa-circle-notch fa-spin mr-2"></i>Send message
          </button>
        </section>

        <p class="mt-10 text-center text-xs text-[#9B7A6E]">
          Bookmark this page to check progress any time. It refreshes automatically.
        </p>
      </template>
    </main>

    <!-- toast -->
    <Transition name="toast">
      <div
        v-if="toast"
        class="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[#2A1B16] px-6 py-3 text-sm text-white shadow-2xl"
        role="status"
      >
        {{ toast }}
      </div>
    </Transition>
  </div>
</template>

<style>
.ap-status {
  font-family: 'Manrope', system-ui, sans-serif;
}
.ap-status .font-display {
  font-family: 'Fraunces', Georgia, serif;
  font-weight: 300;
}
.ap-status :focus-visible {
  outline: 2px solid #e2784a;
  outline-offset: 3px;
}
.ap-status .ap-hero {
  display: block;
  position: relative;
  height: auto;
  min-height: 0;
  background: radial-gradient(120% 140% at 0% 0%, #ffc4a3 0%, #ffe6d6 55%, #fff7f1 100%);
}
.ap-status .btn-peach {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  padding: 0.85rem 1.6rem;
  font-weight: 600;
  font-size: 0.9rem;
  background: #f59a6c;
  color: #2a1b16;
  box-shadow: 0 10px 30px -10px rgba(226, 120, 74, 0.7);
  transition: transform 0.3s, background 0.3s;
}
.ap-status .btn-peach:hover {
  background: #ffc4a3;
  transform: translateY(-2px);
}
.ap-status .btn-peach:disabled {
  opacity: 0.55;
  pointer-events: none;
}
.ap-status .field {
  width: 100%;
  border-radius: 1rem;
  padding: 0.85rem 1rem;
  background: #fff7f1;
  border: 1.5px solid transparent;
  transition: box-shadow 0.25s, border-color 0.25s;
}
.ap-status .field:focus {
  border-color: #f59a6c;
  box-shadow: 0 0 0 4px rgba(245, 154, 108, 0.25);
  outline: none;
}

/* skeleton */
.ap-status .skel {
  background: linear-gradient(90deg, #ffe6d6 25%, #fff0e6 50%, #ffe6d6 75%);
  background-size: 200% 100%;
  animation: apShimmer 1.4s infinite;
}
@keyframes apShimmer {
  to {
    background-position: -200% 0;
  }
}

/* tracker: horizontal on wide screens, vertical on phones */
.ap-status .tracker {
  display: grid;
  gap: 1.1rem;
}
.ap-status .trk {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.9rem;
}
.ap-status .trk:not(:last-child)::after {
  content: '';
  position: absolute;
  left: 1.2rem;
  top: 2.6rem;
  height: calc(100% - 1.1rem + 0.9rem);
  width: 2px;
  background: #ffe6d6;
}
.ap-status .trk.done:not(:last-child)::after {
  background: #f59a6c;
}
.ap-status .trk-dot {
  z-index: 1;
  display: flex;
  height: 2.4rem;
  width: 2.4rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  font-size: 0.85rem;
  background: #ffe6d6;
  color: #9b7a6e;
  transition: all 0.4s;
}
.ap-status .trk-label {
  font-size: 0.9rem;
  color: #9b7a6e;
}
.ap-status .trk.done .trk-dot {
  background: #f59a6c;
  color: #2a1b16;
}
.ap-status .trk.done .trk-label {
  color: #5a413a;
}
.ap-status .trk.active .trk-dot {
  background: #e2784a;
  color: #fff;
  box-shadow: 0 0 0 6px rgba(245, 154, 108, 0.3);
  animation: apPulse 2s infinite;
}
.ap-status .trk.attention .trk-dot {
  background: #c4623a;
  color: #fff;
  box-shadow: 0 0 0 6px rgba(196, 98, 58, 0.25);
  animation: apPulse 2s infinite;
}
.ap-status .trk.active .trk-label,
.ap-status .trk.attention .trk-label {
  font-weight: 700;
  color: #2a1b16;
}
.ap-status .trk.off {
  opacity: 0.45;
}
@keyframes apPulse {
  50% {
    box-shadow: 0 0 0 10px rgba(245, 154, 108, 0.08);
  }
}
@media (min-width: 640px) {
  .ap-status .tracker {
    grid-template-columns: repeat(6, 1fr);
    gap: 0;
  }
  .ap-status .trk {
    flex-direction: column;
    gap: 0.6rem;
    text-align: center;
  }
  .ap-status .trk:not(:last-child)::after {
    left: calc(50% + 1.5rem);
    top: 1.2rem;
    height: 2px;
    width: calc(100% - 3rem);
  }
}

/* activity feed */
.ap-status .feed {
  position: relative;
}
.ap-status .feed-item {
  position: relative;
  display: flex;
  gap: 1rem;
}
.ap-status .feed-item:not(:last-child)::before {
  content: '';
  position: absolute;
  left: 1rem;
  top: 2.2rem;
  bottom: 0;
  width: 2px;
  background: #ffe6d6;
}
.ap-status .feed-dot {
  z-index: 1;
  display: flex;
  height: 2rem;
  width: 2rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  background: #ffe6d6;
  color: #e2784a;
  font-size: 0.75rem;
}
.ap-status .feed-item:first-child .feed-dot {
  background: #f59a6c;
  color: #2a1b16;
}
.ap-status .pop {
  animation: apPop 0.6s cubic-bezier(0.3, 1.6, 0.5, 1);
}
@keyframes apPop {
  from {
    transform: scale(0);
  }
}
.toast-enter-active,
.toast-leave-active {
  transition: all 0.3s;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translate(-50%, 12px);
}

@media (prefers-reduced-motion: reduce) {
  .ap-status *,
  .ap-status *::before,
  .ap-status *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}
</style>