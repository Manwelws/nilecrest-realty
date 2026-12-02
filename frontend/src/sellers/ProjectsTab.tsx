import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import {
  createProject,
  fetchProjects,
  fetchSellers,
  updateProject,
  type Project,
  type ProjectPayload,
  type Seller,
} from "../api/sellers";
import ModalDialog from "../ModalDialog";
import {
  CatalogFilterBar,
  CatalogModalFooter,
  emptyPage,
  PAGE_LIMIT,
  PaginationBar,
  TableEmptyState,
  useCatalogModal,
  useCatalogQuery,
  WorkspaceTableShell,
} from "./catalogShared";

interface ProjectsTabProps {
  token: string;
  canEdit: boolean;
  onError: (message: string | undefined) => void;
  onSuccess: (message: string) => void;
}

function ProjectFormModal({
  open,
  editing,
  developerSellers,
  error,
  submitting,
  onDismissError,
  onClose,
  onSubmit,
}: {
  open: boolean;
  editing?: Project;
  developerSellers: Seller[];
  error?: string;
  submitting: boolean;
  onDismissError: () => void;
  onClose: () => void;
  onSubmit: (payload: ProjectPayload) => void;
}) {
  const formId = useId();
  const [name, setName] = useState("");
  const [ownerId, setOwnerId] = useState("");

  useEffect(() => {
    if (!open) return;
    setName(editing?.name ?? "");
    setOwnerId(
      editing ? String(editing.owner_id) : developerSellers[0] ? String(developerSellers[0].owner_id) : "",
    );
  }, [open, editing, developerSellers]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit({
      owner_id: Number(ownerId),
      name: name.trim(),
    });
  }

  return (
    <ModalDialog
      open={open}
      title={editing ? "Edit Project" : "Add Project"}
      error={error}
      onDismissError={onDismissError}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={`${formId}-project-name`} className="mb-1.5 block text-sm font-medium">
            Project Name
          </label>
          <input
            id={`${formId}-project-name`}
            type="text"
            required
            maxLength={180}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="form-input"
          />
        </div>
        <div>
          <label htmlFor={`${formId}-project-owner`} className="mb-1.5 block text-sm font-medium">
            Developer Seller
          </label>
          <select
            id={`${formId}-project-owner`}
            required
            value={ownerId}
            onChange={(event) => setOwnerId(event.target.value)}
            className="form-input"
          >
            {developerSellers.map((seller) => (
              <option key={seller.owner_id} value={seller.owner_id}>
                {seller.name}
              </option>
            ))}
          </select>
        </div>
        <CatalogModalFooter
          submitting={submitting}
          submitDisabled={!ownerId}
          saveLabel="Save Project"
          onClose={onClose}
        />
      </form>
    </ModalDialog>
  );
}

export default function ProjectsTab({ token, canEdit, onError, onSuccess }: ProjectsTabProps) {
  const filterId = useId();
  const [query, setQuery] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [offset, setOffset] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);
  const modal = useCatalogModal<Project>(onError);

  const loadProjects = useCallback(
    async (signal: AbortSignal) => {
      const [projects, developers] = await Promise.all([
        fetchProjects(
          token,
          {
            owner_id: ownerId ? Number(ownerId) : undefined,
            q: query.trim() || undefined,
            limit: PAGE_LIMIT,
            offset,
          },
          signal,
        ),
        fetchSellers(token, { owner_type: "developer", limit: 200, offset: 0 }, signal),
      ]);
      return { projects, developers: developers.items };
    },
    [token, ownerId, query, offset, refreshTick],
  );

  const { data, loading } = useCatalogQuery(loadProjects, onError);
  const page = data?.projects ?? emptyPage<Project>();
  const developerSellers = data?.developers ?? [];
  const hasFilters = Boolean(query.trim() || ownerId);

  return (
    <>
      <CatalogFilterBar
        filters={
          <>
            <div>
              <label htmlFor={`${filterId}-project-q`} className="mb-1 block text-xs font-medium text-slate-700">
                Search Projects
              </label>
              <input
                id={`${filterId}-project-q`}
                type="search"
                placeholder="Project or Developer name…"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setOffset(0);
                }}
                className="form-input"
              />
            </div>
            <div>
              <label htmlFor={`${filterId}-project-owner`} className="mb-1 block text-xs font-medium text-slate-700">
                Filter by Developer Seller
              </label>
              <select
                id={`${filterId}-project-owner`}
                value={ownerId}
                onChange={(event) => {
                  setOwnerId(event.target.value);
                  setOffset(0);
                }}
                className="form-input"
              >
                <option value="">All developer sellers</option>
                {developerSellers.map((seller) => (
                  <option key={seller.owner_id} value={seller.owner_id}>
                    {seller.name}
                  </option>
                ))}
              </select>
            </div>
          </>
        }
        addAction={
          canEdit && (
            <button
              type="button"
              className="primary-button shrink-0"
              disabled={developerSellers.length === 0}
              onClick={() => modal.openModal()}
            >
              Add Project
            </button>
          )
        }
      />

      <WorkspaceTableShell
        loading={loading}
        empty={
          page.items.length === 0 ? (
            <TableEmptyState
              label="projects"
              hasFilters={hasFilters}
              onClearFilters={() => {
                setQuery("");
                setOwnerId("");
                setOffset(0);
              }}
            />
          ) : null
        }
        pagination={
          <PaginationBar
            total={page.total}
            limit={page.limit}
            offset={page.offset}
            loading={loading}
            onOffsetChange={setOffset}
          />
        }
      >
        {page.items.length > 0 && (
          <table className="w-full min-w-[32rem] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th scope="col" className="px-4 py-3">Project Name</th>
                <th scope="col" className="px-4 py-3">Developer Seller</th>
                {canEdit && <th scope="col" className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {page.items.map((project) => (
                <tr key={project.project_id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-medium text-slate-900">{project.name}</td>
                  <td className="px-4 py-3 text-slate-700">{project.owner_name}</td>
                  {canEdit && (
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        aria-label={`Edit ${project.name}`}
                        className="secondary-button"
                        onClick={() => modal.openModal(project)}
                      >
                        Edit
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </WorkspaceTableShell>

      <ProjectFormModal
        open={modal.open}
        editing={modal.editing}
        developerSellers={developerSellers}
        error={modal.modalError}
        submitting={modal.submitting}
        onDismissError={() => modal.setModalError(undefined)}
        onClose={modal.closeModal}
        onSubmit={(payload) => {
          const editing = modal.editing;
          void modal.submitForm(
            async () => {
              if (editing) {
                await updateProject(token, editing.project_id, payload);
              } else {
                await createProject(token, payload);
              }
            },
            editing ? "Project updated." : "Project created.",
            onSuccess,
            () => setRefreshTick((tick) => tick + 1),
          );
        }}
      />
    </>
  );
}
