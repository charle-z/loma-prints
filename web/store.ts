import { configureStore, createSlice, PayloadAction } from '@reduxjs/toolkit'
import type { Receipt, Shipping } from '../shared/checkout'
export type Step = 'shop' | 'form' | 'summary' | 'sending' | 'status'
type State = { item: string; step: Step; key?: string; receipt?: Receipt }
const initial: State = { item: 'colina', step: 'shop' }
const slot = 'loma.v1'
function persisted() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(slot) || 'null')
    if (saved?.key && typeof saved.key === 'string')
      return { item: saved.item, step: 'status' as const, key: saved.key }
    if (saved?.until > Date.now()) return { item: saved.item, step: 'form' as const }
    if (saved) sessionStorage.removeItem(slot)
  } catch {
    return initial
  }
  return initial
}
type Draft = Partial<Shipping> & { installments?: number }
export function draft(): Draft {
  try {
    const x = JSON.parse(sessionStorage.getItem(slot) || 'null')
    if (x?.until > Date.now()) return x.shipping || {}
  } catch {
    return {}
  }
  return {}
}
const flow = createSlice({
  name: 'purchase',
  initialState: persisted as () => State,
  reducers: {
    choose: (_, a: PayloadAction<string>) => ({ item: a.payload, step: 'shop' }),
    enter: (s, a: PayloadAction<'form' | 'summary'>) => {
      s.step = a.payload
    },
    send: (s, a: PayloadAction<string>) => {
      s.step = 'sending'
      s.key = a.payload
    },
    status: (s, a: PayloadAction<Receipt | undefined>) => {
      s.step = 'status'
      s.receipt = a.payload
    },
  },
})
export const { choose, enter, send, status } = flow.actions
export function remember(state: State, shipping?: Draft) {
  try {
    if (state.step === 'shop') sessionStorage.removeItem(slot)
    else
      sessionStorage.setItem(
        slot,
        JSON.stringify(
          state.key
            ? { item: state.item, key: state.key }
            : { item: state.item, until: Date.now() + 900000, shipping },
        ),
      )
    return true
  } catch {
    return false
  }
}
export function makeStore() {
  const store = configureStore({ reducer: { purchase: flow.reducer }, devTools: false })
  store.subscribe(() => remember(store.getState().purchase, draft()))
  return store
}
export type StateView = ReturnType<ReturnType<typeof makeStore>['getState']>
