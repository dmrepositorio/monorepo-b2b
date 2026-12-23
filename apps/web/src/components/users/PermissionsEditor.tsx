import { useQuery } from '@tanstack/react-query';
import { getPermissionsCatalog } from '../../lib/api';

type Props = {
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
};

export function PermissionsEditor({ value, onChange, disabled }: Props) {
  const { data: catalog, isLoading } = useQuery({
    queryKey: ['permissions-catalog'],
    queryFn: getPermissionsCatalog,
  });

  if (isLoading) return <p className="muted">Carregando permissões…</p>;
  if (!catalog) return <p className="error" role="alert">Catálogo indisponível.</p>;

  const toggle = (chave: string) => {
    if (disabled) return;
    onChange(
      value.includes(chave) ? value.filter((p) => p !== chave) : [...value, chave],
    );
  };

  return (
    <div className="perm-grid">
      {catalog.areas.map((grupo) => (
        <fieldset key={grupo.area} className="perm-group" disabled={disabled}>
          <legend>{grupo.area}</legend>
          <ul className="perm-list">
            {grupo.itens.map((item) => (
              <li key={item.chave}>
                <label className="perm-item">
                  <input
                    type="checkbox"
                    checked={value.includes(item.chave)}
                    onChange={() => toggle(item.chave)}
                    disabled={disabled}
                  />
                  <span>
                    <code>{item.chave}</code>
                    <small>{item.descricao}</small>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      ))}
    </div>
  );
}

export function defaultPermissionsForProfile(
  perfil: string,
  catalog: { perfis: Record<string, string[]> } | undefined,
): string[] {
  if (!catalog) return [];
  return [...(catalog.perfis[perfil] ?? [])];
}
