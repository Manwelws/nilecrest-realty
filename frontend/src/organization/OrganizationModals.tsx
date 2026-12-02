import { useEffect, useId, useState, type FormEvent } from "react";
import { roleLabels, type AgentProfile, type AgentRole } from "../api/auth";
import {
  fetchOffboardPreview,
  type AgentCreatePayload,
  type AgentUpdatePayload,
  type BranchPayload,
  type BranchRecord,
  type OffboardPreview,
  type TeamPayload,
  type TeamRecord,
} from "../api/organization";
import ModalDialog from "../ModalDialog";
import { CatalogModalFooter, formatCatalogError } from "../sellers/catalogShared";

const ALL_ROLES: readonly AgentRole[] = [
  "broker",
  "senior_broker",
  "team_lead",
  "branch_manager",
  "admin",
];
const TEAM_ROLES: readonly AgentRole[] = ["broker", "senior_broker", "team_lead"];

export function isPrivilegedRole(role: AgentRole): boolean {
  return role === "branch_manager" || role === "admin";
}

export function canManageTargetAgent(callerRole: AgentRole, targetRole: AgentRole): boolean {
  if (callerRole === "admin") return true;
  if (callerRole === "branch_manager") return !isPrivilegedRole(targetRole);
  return false;
}

export function BranchFormModal({
  open,
  editing,
  error,
  submitting,
  onDismissError,
  onClose,
  onSubmit,
}: {
  open: boolean;
  editing?: BranchRecord;
  error?: string;
  submitting: boolean;
  onDismissError: () => void;
  onClose: () => void;
  onSubmit: (payload: BranchPayload) => void;
}) {
  const formId = useId();
  const [name, setName] = useState("");
  const [city, setCity] = useState("");

  useEffect(() => {
    if (!open) return;
    setName(editing?.name ?? "");
    setCity(editing?.city ?? "");
  }, [open, editing]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit({ name: name.trim(), city: city.trim() });
  }

  return (
    <ModalDialog
      open={open}
      title={editing ? "Edit Branch" : "Add Branch"}
      error={error}
      onDismissError={onDismissError}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={`${formId}-branch-name`} className="mb-1.5 block text-sm font-medium">
            Branch Name
          </label>
          <input
            id={`${formId}-branch-name`}
            type="text"
            required
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="form-input"
          />
        </div>
        <div>
          <label htmlFor={`${formId}-branch-city`} className="mb-1.5 block text-sm font-medium">
            City
          </label>
          <input
            id={`${formId}-branch-city`}
            type="text"
            required
            maxLength={100}
            value={city}
            onChange={(event) => setCity(event.target.value)}
            className="form-input"
          />
        </div>
        <CatalogModalFooter
          submitting={submitting}
          saveLabel={editing ? "Save Changes" : "Create Branch"}
          onClose={onClose}
        />
      </form>
    </ModalDialog>
  );
}

export function TeamFormModal({
  open,
  editing,
  branches,
  error,
  submitting,
  onDismissError,
  onClose,
  onSubmit,
}: {
  open: boolean;
  editing?: TeamRecord;
  branches: BranchRecord[];
  error?: string;
  submitting: boolean;
  onDismissError: () => void;
  onClose: () => void;
  onSubmit: (payload: TeamPayload) => void;
}) {
  const formId = useId();
  const [branchId, setBranchId] = useState("");
  const [name, setName] = useState("");

  useEffect(() => {
    if (!open) return;
    setBranchId(editing ? String(editing.branch_id) : branches[0] ? String(branches[0].branch_id) : "");
    setName(editing?.name ?? "");
  }, [open, editing, branches]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit({ branch_id: Number(branchId), name: name.trim() });
  }

  return (
    <ModalDialog
      open={open}
      title={editing ? "Edit Team" : "Add Team"}
      error={error}
      onDismissError={onDismissError}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={`${formId}-team-branch`} className="mb-1.5 block text-sm font-medium">
            Branch
          </label>
          <select
            id={`${formId}-team-branch`}
            required
            value={branchId}
            onChange={(event) => setBranchId(event.target.value)}
            className="form-input"
          >
            {branches.length === 0 && <option value="">No branches available</option>}
            {branches.map((branch) => (
              <option key={branch.branch_id} value={branch.branch_id}>
                {branch.name} ({branch.city})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${formId}-team-name`} className="mb-1.5 block text-sm font-medium">
            Team Name
          </label>
          <input
            id={`${formId}-team-name`}
            type="text"
            required
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="form-input"
          />
        </div>
        <CatalogModalFooter
          submitting={submitting}
          submitDisabled={!branchId}
          saveLabel={editing ? "Save Changes" : "Create Team"}
          onClose={onClose}
        />
      </form>
    </ModalDialog>
  );
}

export function AgentFormModal({
  open,
  editing,
  callerRole,
  teams,
  error,
  submitting,
  onDismissError,
  onClose,
  onSubmit,
}: {
  open: boolean;
  editing?: AgentProfile;
  callerRole: AgentRole;
  teams: TeamRecord[];
  error?: string;
  submitting: boolean;
  onDismissError: () => void;
  onClose: () => void;
  onSubmit: (payload: AgentCreatePayload | AgentUpdatePayload) => void;
}) {
  const formId = useId();
  const allowedRoles = callerRole === "admin" ? ALL_ROLES : TEAM_ROLES;
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<AgentRole>("broker");
  const [teamId, setTeamId] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    if (!open) return;
    const initialRole = editing?.role ?? "broker";
    setFullName(editing?.full_name ?? "");
    setRole(initialRole);
    setTeamId(
      editing?.team_id !== null && editing?.team_id !== undefined
        ? String(editing.team_id)
        : isPrivilegedRole(initialRole)
          ? ""
          : teams[0]
            ? String(teams[0].team_id)
            : "",
    );
    setEmail(editing?.email ?? "");
    setPassword("");
  }, [open, editing, teams]);

  const teamDisabled = isPrivilegedRole(role);

  function handleRoleChange(nextRole: AgentRole) {
    setRole(nextRole);
    if (isPrivilegedRole(nextRole)) {
      setTeamId("");
    } else if (!teamId && teams[0]) {
      setTeamId(String(teams[0].team_id));
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const resolvedTeamId = teamDisabled ? null : teamId ? Number(teamId) : null;
    if (editing) {
      const payload: AgentUpdatePayload = {
        full_name: fullName.trim(),
        role,
        team_id: resolvedTeamId,
        email: email.trim(),
      };
      if (password.trim()) {
        payload.password = password;
      }
      onSubmit(payload);
      return;
    }

    onSubmit({
      full_name: fullName.trim(),
      role,
      team_id: resolvedTeamId,
      email: email.trim(),
      password,
    });
  }

  return (
    <ModalDialog
      open={open}
      title={editing ? "Edit Agent" : "Add Agent"}
      error={error}
      onDismissError={onDismissError}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={`${formId}-agent-name`} className="mb-1.5 block text-sm font-medium">
            Full Name
          </label>
          <input
            id={`${formId}-agent-name`}
            type="text"
            required
            maxLength={150}
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            className="form-input"
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={`${formId}-agent-role`} className="mb-1.5 block text-sm font-medium">
              Role
            </label>
            <select
              id={`${formId}-agent-role`}
              value={role}
              onChange={(event) => handleRoleChange(event.target.value as AgentRole)}
              className="form-input"
            >
              {allowedRoles.map((optionRole) => (
                <option key={optionRole} value={optionRole}>
                  {roleLabels[optionRole]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${formId}-agent-team`} className="mb-1.5 block text-sm font-medium">
              Team {teamDisabled ? "(Optional)" : "*"}
            </label>
            <select
              id={`${formId}-agent-team`}
              disabled={teamDisabled}
              required={!teamDisabled}
              value={teamId}
              onChange={(event) => setTeamId(event.target.value)}
              className="form-input disabled:bg-slate-100 disabled:text-slate-500"
            >
              <option value="">{teamDisabled ? "Brokerage-wide (No team)" : "Select a Team"}</option>
              {teams.map((team) => (
                <option key={team.team_id} value={team.team_id}>
                  {team.name} ({team.branch_name})
                </option>
              ))}
            </select>
          </div>
        </div>
        {teamDisabled && (
          <p className="text-xs text-slate-600">
            Branch Managers and Admins operate brokerage-wide without a Team assignment.
          </p>
        )}
        <div>
          <label htmlFor={`${formId}-agent-email`} className="mb-1.5 block text-sm font-medium">
            Email
          </label>
          <input
            id={`${formId}-agent-email`}
            type="email"
            required
            maxLength={255}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="form-input"
          />
        </div>
        <div>
          <label htmlFor={`${formId}-agent-password`} className="mb-1.5 block text-sm font-medium">
            {editing ? "Reset Password (optional)" : "Password"}
          </label>
          <input
            id={`${formId}-agent-password`}
            type="password"
            required={!editing}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={editing ? "Leave blank to keep current password" : ""}
            className="form-input"
          />
        </div>
        {editing && (
          <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            To deactivate an Agent and reassign their Clients and non-sold Properties, use the Offboard Agent action.
          </p>
        )}
        <CatalogModalFooter
          submitting={submitting}
          submitDisabled={!teamDisabled && !teamId}
          saveLabel={editing ? "Save Changes" : "Create Agent"}
          onClose={onClose}
        />
      </form>
    </ModalDialog>
  );
}

export function OffboardAgentModal({
  token,
  agent,
  activeAgents,
  error,
  submitting,
  onDismissError,
  onClose,
  onConfirm,
}: {
  token: string;
  agent?: AgentProfile;
  activeAgents: AgentProfile[];
  error?: string;
  submitting: boolean;
  onDismissError: () => void;
  onClose: () => void;
  onConfirm: (targetAgentId: number) => void;
}) {
  const selectId = useId();
  const [preview, setPreview] = useState<OffboardPreview>();
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string>();
  const [targetAgentId, setTargetAgentId] = useState("");

  const candidates = activeAgents.filter((candidate) => candidate.agent_id !== agent?.agent_id);

  useEffect(() => {
    if (!agent) return;
    setPreview(undefined);
    setPreviewError(undefined);
    setTargetAgentId("");
    const controller = new AbortController();
    setPreviewLoading(true);
    void fetchOffboardPreview(token, agent.agent_id, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) {
          setPreview(result);
          setPreviewLoading(false);
        }
      },
      (failure) => {
        if (!controller.signal.aborted) {
          setPreviewError(formatCatalogError(failure));
          setPreviewLoading(false);
        }
      },
    );
    return () => controller.abort();
  }, [token, agent]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!targetAgentId) return;
    onConfirm(Number(targetAgentId));
  }

  return (
    <ModalDialog
      open={Boolean(agent)}
      title={agent ? `Offboard ${agent.full_name}` : "Offboard Agent"}
      error={error ?? previewError}
      closeDisabled={submitting}
      onDismissError={() => {
        setPreviewError(undefined);
        onDismissError();
      }}
      onClose={onClose}
    >
      {agent && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            <p className="font-semibold">Atomic transfer and deactivation</p>
            <p className="mt-1 text-xs">
              All Clients and non-sold Properties assigned to {agent.full_name} will transfer atomically
              to the selected Target Agent. Historical Deals and sold Properties remain on record under {agent.full_name}.
            </p>
          </div>

          {previewLoading ? (
            <p role="status" className="text-sm text-slate-600">
              Loading offboarding impact summary…
            </p>
          ) : preview ? (
            <dl className="grid grid-cols-3 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-center">
              <div>
                <dt className="text-xs text-slate-600">Clients to transfer</dt>
                <dd className="mt-1 text-lg font-semibold text-slate-900">{preview.clients_count}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-600">Non-sold Properties</dt>
                <dd className="mt-1 text-lg font-semibold text-slate-900">
                  {preview.non_sold_properties_count}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-600">Sold Properties</dt>
                <dd className="mt-1 text-lg font-semibold text-slate-900">
                  {preview.sold_properties_count}
                </dd>
              </div>
            </dl>
          ) : null}

          <div>
            <label htmlFor={selectId} className="mb-1.5 block text-sm font-medium">
              Target Agent
            </label>
            <select
              id={selectId}
              required
              disabled={submitting || previewLoading || Boolean(previewError)}
              value={targetAgentId}
              onChange={(event) => setTargetAgentId(event.target.value)}
              className="form-input"
            >
              <option value="">Select an active Target Agent</option>
              {candidates.map((candidate) => (
                <option key={candidate.agent_id} value={candidate.agent_id}>
                  {candidate.full_name} ({roleLabels[candidate.role]}
                  {candidate.team_name ? ` · ${candidate.team_name}` : " · Brokerage-wide"})
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="secondary-button" disabled={submitting} onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex min-h-10 items-center justify-center rounded-md bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-65"
              disabled={submitting || previewLoading || Boolean(previewError) || !targetAgentId}
            >
              {submitting ? "Offboarding…" : "Confirm Offboarding"}
            </button>
          </div>
        </form>
      )}
    </ModalDialog>
  );
}
