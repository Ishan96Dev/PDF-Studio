// Summarize and Ask. See .superpowers/all-features/BASE.md.
import { useSessions } from '../../doc/session'
import { registerAsk, registerCommand, registerDialog } from '../registry'
import { useUi } from '../../app/commands'
import { AskPanel } from './Panel'
import { watchSelection } from './selection'
import { SettingsDialog } from './SettingsDialog'
import { discoverLocal, dropChat, openSettings, report, useAi } from './store'
import { usePanelTab } from './tab'

registerAsk({ Panel: AskPanel })
registerDialog(SettingsDialog)

registerCommand({ id: 'ai.settings', title: 'AI settings', keywords: ['api key', 'provider', 'model'], run: openSettings })
registerCommand({
  id: 'ai.summarize',
  title: 'Summarize this document',
  keywords: ['ai', 'summary'],
  needsDocument: true,
  run: () => {
    usePanelTab.setState({ tab: 'summarize' })
    useUi.setState({ ask: true })
  }
})

watchSelection()

// Ollama and LM Studio, if they are running.
void discoverLocal().catch(report)

// A closed document takes its conversation with it.
useSessions.subscribe(({ sessions }) => {
  for (const id of Object.keys(useAi.getState().chats)) {
    if (!sessions.some((session) => session.id === id)) dropChat(id)
  }
})
