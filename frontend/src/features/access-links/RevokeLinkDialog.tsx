import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui'
import { needsRefresh } from './accessLinksReducer'
import type { RevokeDialogState } from './accessLinksReducer'
import { LinkTargets } from './LinksShared'

// Telas 15 a 17: confirmação inequívoca, processamento sem envio duplo e falha com nova tentativa.
// Conflito (vínculo mudou) e resposta perdida não oferecem repetir: só "Atualizar lista".
export function RevokeLinkDialog({
  dialog,
  onCancel,
  onConfirm,
  onRefresh,
  fallbackFocus,
}: {
  dialog: RevokeDialogState
  onCancel: () => void
  onConfirm: () => void
  onRefresh: () => void
  fallbackFocus: () => HTMLElement | null
}) {
  const processing = dialog.phase === 'processing'
  const refresh = needsRefresh(dialog.phase)
  const canConfirm = dialog.phase === 'ready' || dialog.phase === 'failed'

  function renderActions() {
    if (processing) return <Button variant="danger" disabled>Aguarde…</Button>
    if (refresh) return <Button onClick={onRefresh}>Atualizar lista</Button>
    return (
      <>
        <Button variant="secondary" onClick={onCancel}>Cancelar</Button>
        <Button variant="danger" onClick={onConfirm}>
          {dialog.phase === 'failed' ? 'Tentar desvincular novamente' : 'Confirmar desvinculação'}
        </Button>
      </>
    )
  }

  return (
    <Modal
      title={processing ? 'Desvinculando paciente…' : 'Desvincular paciente?'}
      busy={processing}
      onCancel={refresh ? onRefresh : onCancel}
      onConfirm={onConfirm}
      confirmEnabled={canConfirm}
      hint={refresh ? undefined : 'Enter confirma · Esc cancela'}
      fallbackFocus={fallbackFocus}
      description={(
        <>
          <LinkTargets dentist={dialog.dentist} patient={dialog.link} />
          <p>Este dentista perderá o acesso ao prontuário deste paciente. O prontuário e as evoluções serão preservados.</p>
        </>
      )}
      actions={renderActions()}
    >
      <p className="links-dialog-muted">Esta ação não exclui o paciente nem seu histórico.</p>
      <div aria-live="polite">
        {processing && (
          <p className="links-dialog-status">
            Aguarde a confirmação. O vínculo permanece na lista enquanto a alteração é processada.
            A operação já foi enviada e não pode ser cancelada.
          </p>
        )}
      </div>
      {dialog.phase === 'failed' && dialog.error && <p className="form-error links-dialog-error" role="alert">{dialog.error}</p>}
      {refresh && dialog.error && <p className="links-notice warning links-dialog-error" role="alert">{dialog.error}</p>}
    </Modal>
  )
}
