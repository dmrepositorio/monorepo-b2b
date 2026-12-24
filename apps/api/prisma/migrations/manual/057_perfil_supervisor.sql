-- O perfil `gestor` passa a se chamar `supervisor` (#45): o responsável no
-- cliente. Só troca o nome; as permissões marcadas em cada conta não mudam.
UPDATE users SET role = 'supervisor' WHERE role = 'gestor';

-- Rollback:
-- UPDATE users SET role = 'gestor' WHERE role = 'supervisor';
