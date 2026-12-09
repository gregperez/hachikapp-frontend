"use client";

import { LoadingState, Modal, Notice, PageHeader, StatusBadge } from "@/components/ui";
import { PasswordPolicy, visiblePasswordChecks } from "@/components/password-policy";
import { setVerification } from "@/lib/access";
import { api, dataOf, errorMessage } from "@/lib/api";
import { formatDate, initials } from "@/lib/format";
import { usePasswordMinLength } from "@/lib/password-policy";
import type { ApiEnvelope, CursorPage, Role, User } from "@/lib/types";
import { BadgeCheck, ChevronLeft, ChevronRight, Eye, EyeOff, MoreHorizontal, Plus, Search, ShieldCheck, UserCog, Users } from "lucide-react";
import { FormEvent, useEffect, useMemo, useState } from "react";

const PAGE_SIZE = 10;

export default function UsersPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [page, setPage] = useState<CursorPage<User> | null>(null);
  const [cursor, setCursor] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [rolesUser, setRolesUser] = useState<User | null>(null);
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [notice, setNotice] = useState<{ message: string; kind: "success" | "error" } | null>(null);

  async function loadUsers(activeCursor = cursor) {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
      if (activeCursor) params.set("cursor", activeCursor);
      const envelope = await api<ApiEnvelope<CursorPage<User>>>(`v1/users?${params}`);
      const result = dataOf(envelope);
      const hydratedUsers = await Promise.all(
        (result.data || []).map(async (user) => {
          try {
            const detail = await api<ApiEnvelope<User>>(`v1/users/${encodeURIComponent(user.id)}`);
            return dataOf(detail);
          } catch {
            return user;
          }
        }),
      );
      setPage(result);
      setUsers(hydratedUsers);
    } catch (caught) {
      setNotice({ message: errorMessage(caught), kind: "error" });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadUsers("");
    api<ApiEnvelope<CursorPage<Role>>>("v1/roles?limit=100")
      .then((envelope) => setRoles(dataOf(envelope).data || []))
      .catch(() => undefined);
    if (new URLSearchParams(window.location.search).get("create")) setCreateOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    const value = query.trim().toLowerCase();
    return value ? users.filter((user) => `${user.name} ${user.email}`.toLowerCase().includes(value)) : users;
  }, [query, users]);

  async function mutateUser(path: string, body: object, success: string) {
    try {
      await api(path, { method: "PUT", body: JSON.stringify(body) });
      setNotice({ message: success, kind: "success" });
      await loadUsers();
    } catch (caught) {
      setNotice({ message: errorMessage(caught), kind: "error" });
    }
  }

  async function toggleVerification(user: User) {
    const verify = !user.verified;
    try {
      await setVerification(user.id, verify);
      setNotice({ message: verify ? "Veterinario verificado." : "Veterinario suspendido.", kind: "success" });
      await loadUsers();
    } catch (caught) {
      setNotice({ message: errorMessage(caught), kind: "error" });
    }
  }

  async function openRoles(user: User) {
    setRolesUser(user);
    setSelectedRoles((user.roles || []).map((role) => role.id));
    try {
      const envelope = await api<ApiEnvelope<User>>(`v1/users/${encodeURIComponent(user.id)}`);
      const currentUser = dataOf(envelope);
      setRolesUser(currentUser);
      setSelectedRoles((currentUser.roles || []).map((role) => role.id));
    } catch (caught) {
      setNotice({ message: errorMessage(caught), kind: "error" });
      setRolesUser(null);
    }
  }

  async function saveRoles(event: FormEvent) {
    event.preventDefault();
    if (!rolesUser || selectedRoles.length === 0) return;
    try {
      await api(`v1/users/${rolesUser.id}/roles`, { method: "PUT", body: JSON.stringify({ roleIds: selectedRoles }) });
      setNotice({ message: "Roles actualizados correctamente.", kind: "success" });
      setRolesUser(null);
      await loadUsers();
    } catch (caught) {
      setNotice({ message: errorMessage(caught), kind: "error" });
    }
  }

  function nextPage() {
    if (!page?.nextCursor) return;
    setHistory((values) => [...values, cursor]);
    setCursor(page.nextCursor);
    void loadUsers(page.nextCursor);
  }

  function previousPage() {
    const previous = history.at(-1) ?? "";
    setHistory((values) => values.slice(0, -1));
    setCursor(previous);
    void loadUsers(previous);
  }

  return (
    <>
      <PageHeader
        eyebrow="DIRECTORIO"
        title="Usuarios"
        description="Administra cuentas, estados y asignaciones de acceso."
        actions={<button className="button primary" onClick={() => setCreateOpen(true)}><Plus size={17} /> Nuevo usuario</button>}
      />
      <Notice message={notice?.message} kind={notice?.kind} />

      <section className="panel table-panel">
        <div className="table-toolbar">
          <div className="search-box"><Search size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por nombre o correo…" /></div>
          <span className="result-count">{filtered.length} resultados en esta página</span>
        </div>

        {loading ? <LoadingState /> : filtered.length === 0 ? (
          <div className="empty-state"><Users size={30} /><h3>No encontramos usuarios</h3><p>Prueba con otro término o crea una cuenta.</p></div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead><tr><th>Usuario</th><th>Rol</th><th>Estado</th><th>Creado</th><th className="align-right">Acciones</th></tr></thead>
              <tbody>
                {filtered.map((user) => (
                  <tr key={user.id}>
                    <td><div className="user-cell"><span className="avatar">{initials(user.name)}</span><span><strong>{user.name}</strong><small>{user.email}</small></span></div></td>
                    <td><div className="role-tags">{user.isAdmin && <span className="role-tag admin">Admin</span>}{user.accountType === "vet" && <span className="role-tag">Veterinario</span>}{user.accountType === "walker" && <span className="role-tag">Paseador</span>}{(user.roles || []).slice(0, 2).map((role) => <span className="role-tag" key={role.id}>{role.name}</span>)}{user.roles?.length > 2 && <span className="role-tag">+{user.roles.length - 2}</span>}</div></td>
                    <td><StatusBadge active={user.active} />{user.accountType === "vet" && <StatusBadge active={Boolean(user.verified)} on="Verificado" off="Sin verificar" />}</td>
                    <td className="muted-cell">{formatDate(user.createdAt)}</td>
                    <td><div className="row-actions">
                      {user.accountType === "vet" && <button className="icon-button bordered" title={user.verified ? "Suspender veterinario" : "Verificar veterinario"} onClick={() => void toggleVerification(user)}><BadgeCheck size={17} /></button>}
                      <button className="icon-button bordered" title="Gestionar roles" onClick={() => void openRoles(user)}><ShieldCheck size={17} /></button>
                      <button className="icon-button bordered" title={user.isAdmin ? "Quitar administrador" : "Hacer administrador"} onClick={() => void mutateUser(`v1/users/${user.id}/admin`, { isAdmin: !user.isAdmin }, "Privilegios actualizados.")}><UserCog size={17} /></button>
                      <button className="icon-button bordered" title={user.active ? "Desactivar" : "Activar"} onClick={() => void mutateUser(`v1/users/${user.id}/change-status`, { active: !user.active }, `Usuario ${user.active ? "desactivado" : "activado"}.`)}><MoreHorizontal size={18} /></button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="pagination">
          <span>Página {history.length + 1}</span>
          <div>
            <button className="icon-button bordered" disabled={history.length === 0 || loading} onClick={previousPage} aria-label="Página anterior"><ChevronLeft size={18} /></button>
            <button className="icon-button bordered" disabled={!page?.hasNext || loading} onClick={nextPage} aria-label="Página siguiente"><ChevronRight size={18} /></button>
          </div>
        </div>
      </section>

      <CreateUserModal open={createOpen} onClose={() => setCreateOpen(false)} onCreated={() => { setCreateOpen(false); setNotice({ message: "Usuario creado correctamente.", kind: "success" }); void loadUsers(""); }} />

      <Modal open={Boolean(rolesUser)} onClose={() => setRolesUser(null)} title="Asignar roles" description={`Define los accesos de ${rolesUser?.name || "este usuario"}.`}>
        <form onSubmit={saveRoles} className="modal-form">
          <div className="checkbox-list">
            {roles.map((role) => (
              <label className="checkbox-card" key={role.id}>
                <input type="checkbox" checked={selectedRoles.includes(role.id)} onChange={(event) => setSelectedRoles((values) => event.target.checked ? [...values, role.id] : values.filter((id) => id !== role.id))} />
                <span><strong>{role.name}</strong><small>{role.permissions?.length || 0} grupos de permisos</small></span>
                <StatusBadge active={role.active} />
              </label>
            ))}
            {roles.length === 0 && <p className="form-hint">No hay roles disponibles.</p>}
          </div>
          {selectedRoles.length === 0 && <p className="form-hint error-text">Selecciona al menos un rol.</p>}
          <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setRolesUser(null)}>Cancelar</button><button className="button primary" disabled={selectedRoles.length === 0}>Guardar roles</button></div>
        </form>
      </Modal>
    </>
  );
}

function CreateUserModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const passwordMinLength = usePasswordMinLength();
  const [accountType, setAccountType] = useState<"owner" | "vet">("owner");
  const [professionalName, setProfessionalName] = useState("");
  const [clinic, setClinic] = useState("");

  useEffect(() => {
    if (!open) return;
    setName("");
    setEmail("");
    setPassword("");
    setShowPassword(false);
    setAccountType("owner");
    setProfessionalName("");
    setClinic("");
    setError("");
  }, [open]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!visiblePasswordChecks(password, name, email, passwordMinLength).valid) {
      setError("La contraseña no cumple los requisitos indicados.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await api("v1/users", { method: "POST", body: JSON.stringify(accountType === "vet" ? { name, email, password, accountType, professionalName, clinic } : { name, email, password }) });
      onCreated();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Nuevo usuario" description="Crea una cuenta para una persona de tu equipo.">
      <form onSubmit={submit} className="modal-form">
        {error && <div className="form-error">{error}</div>}
        <div className="form-grid two-columns">
          <label>Nombre completo<input name="name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Ej. Paula Reyes" required /></label>
          <label>Correo electrónico<input name="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="paula@empresa.com" required /></label>
        </div>
        <label>Tipo de cuenta
          <select name="accountType" value={accountType} onChange={(event) => setAccountType(event.target.value as "owner" | "vet")}>
            <option value="owner">Dueño de mascota</option>
            <option value="vet">Veterinario</option>
          </select>
        </label>
        {accountType === "vet" && (
          <div className="form-grid two-columns">
            <label>Nombre profesional<input name="professionalName" value={professionalName} onChange={(event) => setProfessionalName(event.target.value)} maxLength={120} placeholder="Ej. Dra. Paula Reyes" required /></label>
            <label>Clínica<input name="clinic" value={clinic} onChange={(event) => setClinic(event.target.value)} maxLength={120} placeholder="Ej. Clínica Huellas" required /></label>
          </div>
        )}
        <label>
          Contraseña temporal
          <span className="password-field">
            <input name="password" type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} minLength={passwordMinLength} maxLength={128} placeholder={`Mínimo ${passwordMinLength} caracteres`} autoComplete="new-password" required />
            <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Ocultar contraseña temporal" : "Mostrar contraseña temporal"} title={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}>
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </span>
        </label>
        <PasswordPolicy password={password} name={name} email={email} minLength={passwordMinLength} />
        <p className="form-hint">Compártela por un canal seguro y solicita cambiarla al ingresar.</p>
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancelar</button><button className="button primary" disabled={submitting}>{submitting ? "Creando…" : "Crear usuario"}</button></div>
      </form>
    </Modal>
  );
}
