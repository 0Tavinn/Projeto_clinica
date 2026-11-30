import { useSyncExternalStore } from 'react'
import { FlaskConical } from 'lucide-react'
import { Button } from '../../components/ui'
import { MOCK_NEXT_OUTCOMES, MOCK_SCENARIOS } from './mockAdapter'
import type { MockAccessLinksAdapter, MockNextOutcome, MockScenario } from './mockAdapter'

// Identifica o modo demonstrativo para não parecer integração concluída e expõe os cenários de teste.
// Substitui a "tecla E" do protótipo: na aplicação não existe atalho para fabricar erros.
export function DemoModeBanner({ adapter, onReset }: { adapter: MockAccessLinksAdapter; onReset: () => void }) {
  const controls = useSyncExternalStore(adapter.subscribe, adapter.getControls)

  return (
    <aside className="links-demo" aria-label="Modo demonstrativo">
      <div className="links-demo-text">
        <FlaskConical size={18} aria-hidden="true" />
        <p>
          <strong>Modo demonstrativo.</strong> Dados fictícios em memória, sem chamadas à API e sem gravação no banco.
          Para usar a API real, defina VITE_ACCESS_LINKS_MODE=api.
        </p>
      </div>
      <div className="links-demo-controls">
        <label>
          Cenário
          <select
            value={controls.scenario}
            onChange={(event) => {
              adapter.setScenario(event.target.value as MockScenario)
              onReset()
            }}
          >
            {MOCK_SCENARIOS.map((scenario) => (
              <option key={scenario.id} value={scenario.id}>{scenario.label}</option>
            ))}
          </select>
        </label>
        <label>
          Próxima operação
          <select
            value={controls.nextOutcome}
            onChange={(event) => adapter.setNextOutcome(event.target.value as MockNextOutcome)}
          >
            {MOCK_NEXT_OUTCOMES.map((outcome) => (
              <option key={outcome.id} value={outcome.id}>{outcome.label}</option>
            ))}
          </select>
        </label>
        <Button
          variant="ghost"
          onClick={() => {
            adapter.reset()
            onReset()
          }}
        >
          Restaurar dados
        </Button>
      </div>
    </aside>
  )
}
