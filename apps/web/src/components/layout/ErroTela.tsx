/** Uma tela falhou (erro ou arquivo que não baixou); o menu continua de pé. */
export function ErroTela() {
  return (
    <div className="page" role="alert">
      <header className="page-header">
        <h1>Não foi possível abrir esta tela</h1>
        <p className="muted">
          Verifique a internet e recarregue. Se continuar, avise o suporte dizendo qual tela era.
        </p>
      </header>
      <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
        Recarregar
      </button>
    </div>
  );
}
