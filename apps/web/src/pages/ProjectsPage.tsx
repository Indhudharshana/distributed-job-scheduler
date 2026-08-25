import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { ProjectDTO } from '@scheduler/shared';
import { Card, Button, Badge, Modal } from '../components/ui/index.js';
import { LoadingSpinner } from '../components/ui/LoadingSpinner.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { FolderKanban, Plus, Layers, ArrowRight } from 'lucide-react';

export const ProjectsPage: React.FC<{
  onNavigate: (tab: string, extraId?: string) => void;
}> = ({ onNavigate }) => {
  const [projects, setProjects] = useState<ProjectDTO[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchProjects = async () => {
    try {
      const data = await api.projects.list();
      setProjects(data);
    } catch (err: any) {
      setError(err.message || 'Failed to load projects');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchProjects();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await api.projects.create({ name, slug, description });
      setIsCreateOpen(false);
      setName('');
      setSlug('');
      setDescription('');
      await fetchProjects();
    } catch (err: any) {
      alert(err.message || 'Failed to create project');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return <LoadingSpinner size="lg" label="Loading projects..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">Projects</h1>
          <p className="text-xs text-gray-400 mt-1">Tenant projects partition your job queues and retry configurations.</p>
        </div>
        <Button size="sm" icon={<Plus className="w-4 h-4" />} onClick={() => setIsCreateOpen(true)}>
          New Project
        </Button>
      </div>

      {projects.length === 0 ? (
        <EmptyState
          title="No Projects Configured"
          description="Create a project to start configuring queues and submitting jobs."
          actionText="Create Project"
          onAction={() => setIsCreateOpen(true)}
          icon={<FolderKanban className="w-8 h-8" />}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {projects.map((proj) => (
            <Card
              key={proj.id}
              className="hover:border-blue-500/30 transition-all duration-200 cursor-pointer flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="font-mono text-xs text-blue-400 font-semibold bg-blue-500/10 px-2.5 py-1 rounded-md border border-blue-500/20">
                    /{proj.slug}
                  </span>
                  <Badge variant="neutral" size="sm">
                    {new Date(proj.createdAt).toLocaleDateString()}
                  </Badge>
                </div>
                <h3 className="text-base font-bold text-gray-100">{proj.name}</h3>
                <p className="text-xs text-gray-400 mt-1 line-clamp-2">
                  {proj.description || 'No description provided.'}
                </p>
              </div>

              <div className="mt-6 pt-4 border-t border-[#1e293b] flex items-center justify-between">
                <button
                  onClick={() => onNavigate('queues', proj.id)}
                  className="flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300 font-medium transition-colors cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>View Queues</span>
                  <ArrowRight className="w-3.5 h-3.5 ml-1" />
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create Project Modal */}
      <Modal isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)} title="Create New Project">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Project Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!slug) {
                  setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
                }
              }}
              className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
              placeholder="e.g. Core API Backend"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Slug (Identifier)</label>
            <input
              type="text"
              required
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs font-mono focus:outline-none focus:border-blue-500"
              placeholder="core-api-backend"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Description (Optional)</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
              placeholder="Brief summary of what this project handles"
            />
          </div>

          <div className="mt-6 flex justify-end gap-3">
            <Button variant="secondary" size="sm" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" isLoading={isSubmitting}>
              Create Project
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
