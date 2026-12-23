import { configureStore, createSlice, PayloadAction } from '@reduxjs/toolkit'
import { posters, type Receipt, type Shipping } from '../shared/checkout'
export type Step = 'shop' | 'form' | 'summary' | 'sending' | 'status'
type State = { item: string; step: Step; key?: string; receipt?: Receipt; until?: number }
const initial: State = { item: 'colina', step: 'shop' }
const slot = 'loma.v1'
const deadline = () => Date.now() + 15 * 60 * 1000
function persisted() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(slot) || 'null')
    if (saved?.key && typeof saved.key === 'string')
      return { item: saved.item, step: 'status' as const, key: saved.key }
    if (!posters.some((p) => p.id === saved?.item)) return initial
    if (
      Number.isSafeInteger(saved.until) &&
      saved.until > Date.now() &&
      saved.until <= deadline()
    ) {
      const d = draft()
      const review = saved.review && d.name && d.email && d.city && d.address && d.installments
      return {
        item: saved.item,
        step: review ? ('summary' as const) : ('form' as const),
        until: saved.until,
      }
    }
    if (saved.until) sessionStorage.removeItem(slot)
    return { item: saved.item, step: 'shop' as const }
  } catch {
    return initial
  }
  return initial
}
type Draft = Partial<Shipping> & { installments?: number }
export function draft(): Draft {
  try {
    const x = JSON.parse(sessionStorage.getItem(slot) || 'null')
    if (
      x?.until > Date.now() &&
      x.shipping &&
      Object.entries(x.shipping).every(([name, value]) =>
        name === 'installments' ? Number.isInteger(value) : typeof value === 'string',
      )
    )
      return x.shipping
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
    enter: (s, a: PayloadAction<{ step: 'form' | 'summary'; until: number }>) => ({
      item: s.item,
      ...a.payload,
    }),
    send: (s, a: PayloadAction<string>) => ({
      item: s.item,
      step: 'sending' as const,
      key: a.payload,
    }),
    status: (s, a: PayloadAction<Receipt | undefined>) => {
      s.step = 'status'
      s.receipt = a.payload
    },
  },
})
export const { choose, send, status } = flow.actions
export const enter = (step: 'form' | 'summary') => flow.actions.enter({ step, until: deadline() })
export function remember(state: State, shipping?: Draft) {
  try {
    if (state.step === 'shop' && state.item === initial.item) sessionStorage.removeItem(slot)
    else
      sessionStorage.setItem(
        slot,
        JSON.stringify(
          state.step === 'shop'
            ? { item: state.item }
            : state.key
              ? { item: state.item, key: state.key }
              : {
                  item: state.item,
                  until: state.until ?? deadline(),
                  shipping,
                  review: state.step === 'summary',
                },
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
