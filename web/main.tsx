import { createRoot } from 'react-dom/client'
import { Provider } from 'react-redux'
import { makeStore } from './store'
import App from './App'
import './styles/base.css'
import './styles/catalog.css'
import './styles/checkout.css'
createRoot(document.getElementById('root')!).render(
  <Provider store={makeStore()}>
    <App />
  </Provider>,
)
