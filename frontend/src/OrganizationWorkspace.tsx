import { useCallback, useEffect, useId, useRef, useState } from "react";
import { roleLabels, type AgentProfile, type AgentRole } from "./api/auth";
import {
  createAgent,
  createBranch,
  createTeam,
  fetchAgents,
  fetchBranches,
  fetchTeams,
  offboardAgent,
  updateAgent,
  updateBranch,
  updateTeam,
  type AgentCreatePayload,
  type AgentUpdatePayload,
  type BranchPayload,
  type BranchRecord,
  type TeamPayload,
  type TeamRecord,
} from "./api/organization";
import {
  AgentFormModal,
  BranchFormModal,
  canManageTargetAgent,
  OffboardAgentModal,
  TeamFormModal,
} from "./organization/OrganizationModals";
import { formatCatalogError, useCatalogModal } from "./sellers/catalogShared";

type OrgTab = "branches-teams" | "agents";

const TABS: Array<{ id: OrgTab; label: string }> = [
  { id: "branches-teams", label: "Branches & Teams" },
  { id: "agents", label: "Agents & Offboarding" },
];

interface OrganizationWorkspaceProps {
  token: string;
  agent: AgentProfile;
  onError: (message: string | undefined) => void;
  onSuccess: (message: string) => void;
}

export default function OrganizationWorkspace({
  token,
  agent,
  onError,
  onSuccess,
}: OrganizationWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<OrgTab>("branches-teams");
  const baseId = useId();
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const [branches, setBranches] = useState<BranchRecord[]>([]);
  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);

  const [teamBranchFilter, setTeamBranchFilter] = useState("");
  const [agentSearch, setAgentSearch] = useState("");
  const [agentRoleFilter, setAgentRoleFilter] = useState<AgentRole | "">("");
  const [agentBranchFilter, setAgentBranchFilter] = useState("");
  const [agentTeamFilter, setAgentTeamFilter] = useState("");
  const [agentStatusFilter, setAgentStatusFilter] = useState<"" | "active" | "inactive">("");

  const branchModal = useCatalogModal<BranchRecord>(onError);
  const teamModal = useCatalogModal<TeamRecord>(onError);
  const agentModal = useCatalogModal<AgentProfile>(onError);

  const [offboardTarget, setOffboardTarget] = useState<AgentProfile>();
  const [offboardError, setOffboardError] = useState<string>();
  const [offboarding, setOffboarding] = useState(false);

  const refresh = useCallback(() => {
    setReloadTick((tick) => tick + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void reloadTick;
    void Promise.all([
      fetchBranches(token, controller.signal),
      fetchTeams(token, undefined, controller.signal),
      fetchAgents(token, {}, controller.signal),
    ]).then(
      ([branchRows, teamRows, agentRows]) => {
        if (controller.signal.aborted) return;
        setBranches(Array.isArray(branchRows) ? branchRows : []);
        setTeams(Array.isArray(teamRows) ? teamRows : []);
        setAgents(Array.isArray(agentRows) ? agentRows : []);
        setLoading(false);
      },
      (failure) => {
        if (!controller.signal.aborted) {
          setLoading(false);
          onErrorRef.current(formatCatalogError(failure));
        }
      },
    );
    return () => controller.abort();
  }, [token, reloadTick]);

  const filteredTeams = teamBranchFilter
    ? teams.filter((team) => String(team.branch_id) === teamBranchFilter)
    : teams;

  const hasAgentFilters = Boolean(
    agentSearch.trim() || agentRoleFilter || agentBranchFilter || agentTeamFilter || agentStatusFilter,
  );

  const filteredAgents = agents.filter((member) => {
    const q = agentSearch.trim().toLowerCase();
    if (q && !member.full_name.toLowerCase().includes(q) && !member.email.toLowerCase().includes(q)) {
      return false;
    }
    if (agentRoleFilter && member.role !== agentRoleFilter) return false;
    if (agentBranchFilter && String(member.branch_id ?? "") !== agentBranchFilter) return false;
    if (agentTeamFilter && String(member.team_id ?? "") !== agentTeamFilter) return false;
    if (agentStatusFilter === "active" && !member.is_active) return false;
    if (agentStatusFilter === "inactive" && member.is_active) return false;
    return true;
  });

  const activeAgents = agents.filter((member) => member.is_active);

  function clearAgentFilters() {
    setAgentSearch("");
    setAgentRoleFilter("");
    setAgentBranchFilter("");
    setAgentTeamFilter("");
    setAgentStatusFilter("");
  }

  function handleBranchSubmit(payload: BranchPayload) {
    const editing = branchModal.editing;
    void branchModal.submitForm(
      async () => {
        if (editing) await updateBranch(token, editing.branch_id, payload);
        else await createBranch(token, payload);
      },
      editing ? "Branch updated." : "Branch created.",
      onSuccess,
      refresh,
    );
  }

  function handleTeamSubmit(payload: TeamPayload) {
    const editing = teamModal.editing;
    void teamModal.submitForm(
      async () => {
        if (editing) await updateTeam(token, editing.team_id, payload);
        else await createTeam(token, payload);
      },
      editing ? "Team updated." : "Team created.",
      onSuccess,
      refresh,
    );
  }

  function handleAgentSubmit(payload: AgentCreatePayload | AgentUpdatePayload) {
    const editing = agentModal.editing;
    void agentModal.submitForm(
      async () => {
        if (editing) await updateAgent(token, editing.agent_id, payload as AgentUpdatePayload);
        else await createAgent(token, payload as AgentCreatePayload);
      },
      editing ? "Agent updated." : "Agent created.",
      onSuccess,
      refresh,
    );
  }

  async function handleConfirmOffboard(targetAgentId: number) {
    if (!offboardTarget || offboarding) return;
    setOffboarding(true);
    setOffboardError(undefined);
    try {
      const result = await offboardAgent(token, offboardTarget.agent_id, targetAgentId);
      onSuccess(
        `Offboarded ${result.offboarded_agent.full_name}. Reassigned ${result.reassigned_clients} Clients and ${result.reassigned_non_sold_properties} non-sold Properties.`,
      );
      setOffboardTarget(undefined);
      refresh();
    } catch (failure) {
      setOffboardError(formatCatalogError(failure));
    } finally {
      setOffboarding(false);
    }
  }

  return (
    <section aria-label="Organization and offboarding workspace" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Organization sections"
          className="inline-flex rounded-lg border border-slate-200 bg-white p-1"
        >
          {TABS.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`${baseId}-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={`${baseId}-panel-${tab.id}`}
                onClick={() => {
                  onError(undefined);
                  setActiveTab(tab.id);
                }}
                className={`rounded-md px-3.5 py-2 text-sm font-medium transition-colors ${
                  selected ? "bg-teal-700 text-white" : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === "branches-teams" && (
        <div
          role="tabpanel"
          id={`${baseId}-panel-branches-teams`}
          aria-labelledby={`${baseId}-tab-branches-teams`}
          className="space-y-6"
        >
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-5">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Branches</h2>
                <p className="text-xs text-slate-600">Physical brokerage offices across cities.</p>
              </div>
              <button
                type="button"
                className="primary-button"
                onClick={() => branchModal.openModal()}
              >
                Add Branch
              </button>
            </div>
            {loading ? (
              <p role="status" className="p-5 text-sm text-slate-600">
                Loading Branches…
              </p>
            ) : branches.length === 0 ? (
              <p className="p-5 text-sm text-slate-600">No Branches have been added yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th scope="col" className="px-4 py-3">Branch Name</th>
                      <th scope="col" className="px-4 py-3">City</th>
                      <th scope="col" className="px-4 py-3">Teams</th>
                      <th scope="col" className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {branches.map((branch) => (
                      <tr key={branch.branch_id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium text-slate-900">{branch.name}</td>
                        <td className="px-4 py-3 text-slate-700">{branch.city}</td>
                        <td className="px-4 py-3 text-slate-700">{branch.team_count}</td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => branchModal.openModal(branch)}
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-5">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Teams</h2>
                <p className="text-xs text-slate-600">
                  Sales units within Branches. Each Team allows at most one active Team Lead.
                </p>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label htmlFor={`${baseId}-team-branch-filter`} className="mb-1 block text-xs font-medium text-slate-700">
                    Filter by Branch
                  </label>
                  <select
                    id={`${baseId}-team-branch-filter`}
                    value={teamBranchFilter}
                    onChange={(event) => setTeamBranchFilter(event.target.value)}
                    className="form-input min-w-44"
                  >
                    <option value="">All Branches</option>
                    {branches.map((branch) => (
                      <option key={branch.branch_id} value={branch.branch_id}>
                        {branch.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  className="primary-button"
                  disabled={branches.length === 0}
                  onClick={() => teamModal.openModal()}
                >
                  Add Team
                </button>
              </div>
            </div>
            {loading ? (
              <p role="status" className="p-5 text-sm text-slate-600">
                Loading Teams…
              </p>
            ) : filteredTeams.length === 0 ? (
              <div className="p-5 text-sm text-slate-600">
                <p>{teamBranchFilter ? "No Teams match this Branch filter." : "No Teams have been added yet."}</p>
                {teamBranchFilter && (
                  <button
                    type="button"
                    className="secondary-button mt-3"
                    onClick={() => setTeamBranchFilter("")}
                  >
                    Clear filters
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th scope="col" className="px-4 py-3">Team Name</th>
                      <th scope="col" className="px-4 py-3">Branch</th>
                      <th scope="col" className="px-4 py-3">Active Team Lead</th>
                      <th scope="col" className="px-4 py-3">Active Agents</th>
                      <th scope="col" className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {filteredTeams.map((team) => (
                      <tr key={team.team_id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium text-slate-900">{team.name}</td>
                        <td className="px-4 py-3 text-slate-700">{team.branch_name}</td>
                        <td className="px-4 py-3 text-slate-700">
                          {team.team_lead ? (
                            <span className="font-medium text-slate-900">{team.team_lead.full_name}</span>
                          ) : (
                            <span className="text-slate-500">Unassigned</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-700">{team.active_agent_count}</td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => teamModal.openModal(team)}
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {activeTab === "agents" && (
        <div
          role="tabpanel"
          id={`${baseId}-panel-agents`}
          aria-labelledby={`${baseId}-tab-agents`}
          className="space-y-4"
        >
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label htmlFor={`${baseId}-agent-search`} className="mb-1.5 block text-xs font-medium text-slate-700">
                  Search Agents
                </label>
                <input
                  id={`${baseId}-agent-search`}
                  type="search"
                  value={agentSearch}
                  onChange={(event) => setAgentSearch(event.target.value)}
                  placeholder="Name or email…"
                  className="form-input"
                />
              </div>
              <div>
                <label htmlFor={`${baseId}-agent-role-filter`} className="mb-1.5 block text-xs font-medium text-slate-700">
                  Role
                </label>
                <select
                  id={`${baseId}-agent-role-filter`}
                  value={agentRoleFilter}
                  onChange={(event) => setAgentRoleFilter(event.target.value as AgentRole | "")}
                  className="form-input"
                >
                  <option value="">All roles</option>
                  {(Object.keys(roleLabels) as AgentRole[]).map((roleOption) => (
                    <option key={roleOption} value={roleOption}>
                      {roleLabels[roleOption]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`${baseId}-agent-branch-filter`} className="mb-1.5 block text-xs font-medium text-slate-700">
                  Branch
                </label>
                <select
                  id={`${baseId}-agent-branch-filter`}
                  value={agentBranchFilter}
                  onChange={(event) => setAgentBranchFilter(event.target.value)}
                  className="form-input"
                >
                  <option value="">All branches</option>
                  {branches.map((branch) => (
                    <option key={branch.branch_id} value={branch.branch_id}>
                      {branch.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`${baseId}-agent-team-filter`} className="mb-1.5 block text-xs font-medium text-slate-700">
                  Team
                </label>
                <select
                  id={`${baseId}-agent-team-filter`}
                  value={agentTeamFilter}
                  onChange={(event) => setAgentTeamFilter(event.target.value)}
                  className="form-input"
                >
                  <option value="">All teams</option>
                  {teams.map((team) => (
                    <option key={team.team_id} value={team.team_id}>
                      {team.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`${baseId}-agent-status-filter`} className="mb-1.5 block text-xs font-medium text-slate-700">
                  Status
                </label>
                <select
                  id={`${baseId}-agent-status-filter`}
                  value={agentStatusFilter}
                  onChange={(event) => setAgentStatusFilter(event.target.value as "" | "active" | "inactive")}
                  className="form-input"
                >
                  <option value="">All statuses</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>
            <button
              type="button"
              className="primary-button shrink-0"
              onClick={() => agentModal.openModal()}
            >
              Add Agent
            </button>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            {loading ? (
              <p role="status" className="p-6 text-sm text-slate-600">
                Loading Agents…
              </p>
            ) : filteredAgents.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <p className="text-sm text-slate-600">
                  {hasAgentFilters ? "No Agents match your filters." : "No Agents have been added yet."}
                </p>
                {hasAgentFilters && (
                  <button type="button" className="secondary-button mt-3" onClick={clearAgentFilters}>
                    Clear filters
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th scope="col" className="px-4 py-3">Agent</th>
                      <th scope="col" className="px-4 py-3">Role</th>
                      <th scope="col" className="px-4 py-3">Branch / Team</th>
                      <th scope="col" className="px-4 py-3">Status</th>
                      <th scope="col" className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {filteredAgents.map((member) => {
                      const canManage = canManageTargetAgent(agent.role, member.role);
                      const canOffboard = canManage && member.is_active && member.agent_id !== agent.agent_id;
                      return (
                        <tr key={member.agent_id} className="hover:bg-slate-50">
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-900">{member.full_name}</p>
                            <p className="text-xs text-slate-600">{member.email}</p>
                          </td>
                          <td className="px-4 py-3">
                            <span className="role-badge">{roleLabels[member.role]}</span>
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            {member.team_id === null
                              ? "Brokerage-wide"
                              : `${member.branch_name ?? "—"} / ${member.team_name ?? "—"}`}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                member.is_active
                                  ? "bg-emerald-100 text-emerald-900"
                                  : "bg-slate-200 text-slate-700"
                              }`}
                            >
                              {member.is_active ? "Active" : "Inactive"}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {canManage ? (
                              <div className="inline-flex flex-wrap justify-end gap-2">
                                <button
                                  type="button"
                                  className="secondary-button"
                                  onClick={() => agentModal.openModal(member)}
                                >
                                  Edit
                                </button>
                                {canOffboard && (
                                  <button
                                    type="button"
                                    className="inline-flex min-h-10 items-center justify-center rounded-md border border-rose-300 bg-white px-3 py-2 text-sm font-semibold text-rose-800 hover:bg-rose-50"
                                    onClick={() => {
                                      onError(undefined);
                                      setOffboardError(undefined);
                                      setOffboardTarget(member);
                                    }}
                                  >
                                    Offboard Agent
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span className="inline-flex rounded-md border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                                Admin managed
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      <BranchFormModal
        open={branchModal.open}
        editing={branchModal.editing}
        error={branchModal.modalError}
        submitting={branchModal.submitting}
        onDismissError={() => branchModal.setModalError(undefined)}
        onClose={branchModal.closeModal}
        onSubmit={handleBranchSubmit}
      />

      <TeamFormModal
        open={teamModal.open}
        editing={teamModal.editing}
        branches={branches}
        error={teamModal.modalError}
        submitting={teamModal.submitting}
        onDismissError={() => teamModal.setModalError(undefined)}
        onClose={teamModal.closeModal}
        onSubmit={handleTeamSubmit}
      />

      <AgentFormModal
        open={agentModal.open}
        editing={agentModal.editing}
        callerRole={agent.role}
        teams={teams}
        error={agentModal.modalError}
        submitting={agentModal.submitting}
        onDismissError={() => agentModal.setModalError(undefined)}
        onClose={agentModal.closeModal}
        onSubmit={handleAgentSubmit}
      />

      <OffboardAgentModal
        token={token}
        agent={offboardTarget}
        activeAgents={activeAgents}
        error={offboardError}
        submitting={offboarding}
        onDismissError={() => setOffboardError(undefined)}
        onClose={() => {
          if (offboarding) return;
          setOffboardError(undefined);
          setOffboardTarget(undefined);
        }}
        onConfirm={(targetAgentId) => {
          void handleConfirmOffboard(targetAgentId);
        }}
      />
    </section>
  );
}
