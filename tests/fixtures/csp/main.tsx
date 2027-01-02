import { createRoot } from 'react-dom/client'
import '../../../src/renderer/src/theme/tokens.css'
import { Select } from '../../../src/renderer/src/ui/Select'

createRoot(document.getElementById('root')!).render(
  <Select label="Paper" value="a4" onChange={() => {}} options={[{ value: 'a4', label: 'A4' }]} />
)
