import { useState, useEffect } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { getLocalRecord, putLocalRecord, enqueueOfflineOperation } from "@/lib/offlineDatabase";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Link } from "wouter";
import {
  ArrowLeft,
  FolderOpen,
  Plus,
  Trash2,
  HelpCircle,
  CheckCircle2,
  Circle,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

async function queueOfflineProjectOperation(userId: string, operation: Record<string, any>) {
  const operationId = `project-op-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  try {
    if (operation.type === "create-project") {
      await enqueueOfflineOperation({
        userId, operationId, entity: "project", action: "create-project",
        recordId: String(operation.localProjectId),
        payload: { name: operation.name, description: operation.description || "" },
      });
    } else if (operation.type === "create-task") {
      await enqueueOfflineOperation({
        userId, operationId, entity: "project", action: "create-task",
        recordId: String(operation.localTaskId),
        payload: { projectId: operation.projectId, title: operation.title, status: operation.status || "pending" },
      });
    }
  } catch {
    throw new Error("This device could not save the offline change. Check available browser storage and try again.");
  }
}

function localRecordId(prefix: string) {
  return `local-${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function ProjectWorkspace() {
  const { user, isLoading: authLoading } = useAuth();
  const { toast } = useToast();
  const isOnline = useOnlineStatus();
  const [projects, setProjects] = useState<any[]>([]);
  const [selectedProject, setSelectedProject] = useState<any>(null);
  const [tasks, setTasks] = useState<any[]>([]);
  const [newProjectName, setNewProjectName] = useState("");
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [showInstructions, setShowInstructions] = useState(false);

  useEffect(() => {
    if (!authLoading && user) {
      loadProjects();
    }
    const onOfflineSyncComplete = () => {
      if (user?.id) void loadProjects();
    };
    window.addEventListener("lenory:offline-sync-complete", onOfflineSyncComplete);
    return () => window.removeEventListener("lenory:offline-sync-complete", onOfflineSyncComplete);
  }, [authLoading, user]);

  const loadProjects = async () => {
    if (!user?.id) return;
    setIsLoading(true);
    try {
      let cached = (await getLocalRecord<any[]>(user.id, "projects", "all")) || [];
      if (!cached.length) {
        try {
          const legacy = JSON.parse(localStorage.getItem(`lenory:projects:${user.id}`) || "[]");
          if (Array.isArray(legacy) && legacy.length) {
            cached = legacy;
            await putLocalRecord(user.id, "projects", "all", legacy);
            localStorage.removeItem(`lenory:projects:${user.id}`);
          }
        } catch {}
      }
      // Paint local projects before attempting any cloud request.
      setProjects(Array.isArray(cached) ? cached : []);
      if (cached.length) {
        setSelectedProject(cached[0]);
        await loadProjectTasks(cached[0].id);
      } else {
        setSelectedProject(null);
        setTasks([]);
      }
      if (!navigator.onLine) return;

      try {
        const response = await apiRequest("GET", "/api/projects");
        const data = await response.json();
        const pendingLocal = cached.filter((project: any) => project?.isPendingSync || String(project?.id || "").startsWith("local-"));
        const merged = [...(Array.isArray(data) ? data : []), ...pendingLocal.filter((local: any) => !(data || []).some((remote: any) => remote.id === local.id))];
        setProjects(merged);
        await putLocalRecord(user.id, "projects", "all", merged);
        if (merged.length && (!selectedProject || !merged.some((p:any)=>p.id===selectedProject.id))) {
          setSelectedProject(merged[0]);
          await loadProjectTasks(merged[0].id);
        }
      } catch (error) {
        console.warn("Project cloud refresh failed; keeping device copy:", error);
      }
    } catch (error) {
      console.error("Load local projects error:", error);
      setProjects([]);
    } finally {
      setIsLoading(false);
    }
  };

  const loadProjectTasks = async (projectId: string) => {
    if (!user?.id || !projectId) return;
    try {
      let cached = (await getLocalRecord<any[]>(user.id, "projectTasks", projectId)) || [];
      if (!cached.length) {
        try {
          const legacy = JSON.parse(localStorage.getItem(`lenory:project-tasks:${user.id}:${projectId}`) || "[]");
          if (Array.isArray(legacy) && legacy.length) {
            cached = legacy;
            await putLocalRecord(user.id, "projectTasks", projectId, legacy);
            localStorage.removeItem(`lenory:project-tasks:${user.id}:${projectId}`);
          }
        } catch {}
      }
      setTasks(Array.isArray(cached) ? cached : []);
      if (!navigator.onLine || String(projectId).startsWith("local-")) return;
      try {
        const response = await apiRequest("GET", `/api/projects/${projectId}/tasks`);
        const data = await response.json();
        const pendingLocal = cached.filter((task: any) => task?.isPendingSync || String(task?.id || "").startsWith("local-"));
        const merged = [...(Array.isArray(data) ? data : []), ...pendingLocal.filter((local: any) => !(data || []).some((remote: any) => remote.id === local.id))];
        setTasks(merged);
        await putLocalRecord(user.id, "projectTasks", projectId, merged);
      } catch (error) {
        console.warn("Project task cloud refresh failed; keeping device copy:", error);
      }
    } catch (error) {
      console.error("Load local project tasks error:", error);
      setTasks([]);
    }
  };

  const handleCreateProject = async () => {
    if (!newProjectName.trim()) {
      toast({ title: "Error", description: "Project name cannot be empty", variant: "destructive" });
      return;
    }
    if (!isOnline) {
      const localId = localRecordId("project");
      const newProject = { id: localId, name: newProjectName.trim(), description: "", createdAt: new Date().toISOString(), isPendingSync: true };
      try {
        await queueOfflineProjectOperation(user!.id, { type: "create-project", localProjectId: localId, name: newProject.name, description: "" });
        const updatedProjects = [...projects, newProject];
        setProjects(updatedProjects);
        await putLocalRecord(user!.id, "projects", "all", updatedProjects);
        setSelectedProject(newProject);
        setTasks([]);
        setNewProjectName("");
        toast({ title: "Project saved on this device", description: "It will sync automatically when your connection returns." });
      } catch (error: any) {
        toast({ title: "Could not save offline project", description: error?.message || "Browser storage is unavailable.", variant: "destructive" });
      }
      return;
    }
    try {
      try {
        const response = await apiRequest("POST", "/api/projects", { name: newProjectName, description: "" });
        const newProject = await response.json();
        const updatedProjects = [...projects, newProject];
        setProjects(updatedProjects);
        await putLocalRecord(user!.id, "projects", "all", updatedProjects);
        setSelectedProject(newProject);
        setNewProjectName("");
        await loadProjectTasks(newProject.id);
        toast({ title: "Success", description: "Project created successfully!", variant: "default" });
      } catch (cloudError) {
        const localId = localRecordId("project");
        const newProject = { id: localId, name: newProjectName.trim(), description: "", createdAt: new Date().toISOString(), isPendingSync: true };
        await queueOfflineProjectOperation(user!.id, { type: "create-project", localProjectId: localId, name: newProject.name, description: "" });
        const updatedProjects = [...projects, newProject];
        setProjects(updatedProjects);
        await putLocalRecord(user!.id, "projects", "all", updatedProjects);
        setSelectedProject(newProject);
        setTasks([]);
        setNewProjectName("");
        toast({ title: "Project saved on this device", description: "Cloud could not be reached. It will sync when connectivity returns." });
      }
    } catch (error) {
      console.error("Create project error:", error);
      toast({ title: "Error", description: "Failed to create project", variant: "destructive" });
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    try {
      if (!isOnline) {
        await enqueueOfflineOperation({
          userId: user!.id, operationId: "project-delete-" + projectId,
          entity: "project", action: "delete-project", recordId: projectId,
          payload: { projectId },
        });
      } else {
        try {
          await apiRequest("DELETE", `/api/projects/${projectId}`, {});
        } catch {
          await enqueueOfflineOperation({ userId: user!.id, operationId: "project-delete-" + projectId, entity: "project", action: "delete-project", recordId: projectId, payload: { projectId } });
        }
      }
      const newProjects = projects.filter(p => p.id !== projectId);
      setProjects(newProjects);
      await putLocalRecord(user!.id, "projects", "all", newProjects);
      if (selectedProject?.id === projectId) {
        if (newProjects.length > 0) {
          setSelectedProject(newProjects[0]);
          await loadProjectTasks(newProjects[0].id);
        } else {
          setSelectedProject(null);
          setTasks([]);
        }
      }
      toast({ title: isOnline ? "Success" : "Project deleted on this device", description: isOnline ? "Project deleted" : "Deletion will sync when you reconnect.", variant: "default" });
    } catch (error) {
      console.error("Delete project error:", error);
      toast({ title: "Error", description: "Failed to delete project", variant: "destructive" });
    }
  };

  const handleCreateTask = async () => {
    if (!selectedProject) {
      toast({ title: "Error", description: "Please select a project first", variant: "destructive" });
      return;
    }
    if (!newTaskTitle.trim()) {
      toast({ title: "Error", description: "Task title cannot be empty", variant: "destructive" });
      return;
    }
    if (!isOnline || selectedProject.isPendingSync || String(selectedProject.id).startsWith("local-")) {
      const localTaskId = localRecordId("task");
      const newTask = { id: localTaskId, title: newTaskTitle.trim(), status: "pending", isPendingSync: true };
      try {
        await queueOfflineProjectOperation(user!.id, { type: "create-task", projectId: selectedProject.id, localTaskId, title: newTask.title, status: "pending" });
        const updatedTasks = [...tasks, newTask];
        setTasks(updatedTasks);
        await putLocalRecord(user!.id, "projectTasks", selectedProject.id, updatedTasks);
        setNewTaskTitle("");
        toast({ title: "Task saved on this device", description: "It will sync automatically when the project is online." });
      } catch (error: any) {
        toast({ title: "Could not save task offline", description: error?.message || "Browser storage is unavailable.", variant: "destructive" });
      }
      return;
    }
    try {
      try {
        const response = await apiRequest("POST", `/api/projects/${selectedProject.id}/tasks`, { title: newTaskTitle, status: "pending" });
        const newTask = await response.json();
        const updatedTasks = [...tasks, newTask];
        setTasks(updatedTasks);
        await putLocalRecord(user!.id, "projectTasks", selectedProject.id, updatedTasks);
        setNewTaskTitle("");
        toast({ title: "Success", description: "Task created!", variant: "default" });
      } catch {
        const localTaskId = localRecordId("task");
        const newTask = { id: localTaskId, title: newTaskTitle.trim(), status: "pending", isPendingSync: true };
        await queueOfflineProjectOperation(user!.id, { type: "create-task", projectId: selectedProject.id, localTaskId, title: newTask.title, status: "pending" });
        const updatedTasks = [...tasks, newTask];
        setTasks(updatedTasks);
        await putLocalRecord(user!.id, "projectTasks", selectedProject.id, updatedTasks);
        setNewTaskTitle("");
        toast({ title: "Task saved on this device", description: "It will sync when connectivity returns." });
      }
    } catch (error) {
      console.error("Create task error:", error);
      toast({ title: "Error", description: "Failed to create task", variant: "destructive" });
    }
  };

  const selectedProjectIdForCache = selectedProject?.id;

  const handleToggleTask = async (taskId: string, currentStatus: string) => {
    const newStatus = currentStatus === "completed" ? "pending" : "completed";
    try {
      let updated: any = { ...tasks.find((task) => task.id === taskId), status: newStatus };
      if (!isOnline || taskId.startsWith("local-")) {
        updated.isPendingSync = true;
        await enqueueOfflineOperation({
          userId: user!.id, operationId: "project-task-update-" + taskId + "-" + newStatus,
          entity: "project", action: "update-task", recordId: taskId,
          payload: { taskId, projectId: selectedProject?.id, status: newStatus },
        });
      } else {
        try {
          const response = await apiRequest("PATCH", `/api/tasks/${taskId}`, { status: newStatus });
          updated = await response.json();
        } catch {
          updated.isPendingSync = true;
          await enqueueOfflineOperation({ userId: user!.id, operationId: "project-task-update-" + taskId + "-" + newStatus, entity: "project", action: "update-task", recordId: taskId, payload: { taskId, projectId: selectedProject?.id, status: newStatus } });
        }
      }
      const updatedTasks = tasks.map(t => t.id === taskId ? updated : t);
      setTasks(updatedTasks);
      if (selectedProjectIdForCache) await putLocalRecord(user!.id, "projectTasks", selectedProjectIdForCache, updatedTasks);
      toast({ title: isOnline ? "Success" : "Saved on this device", description: isOnline ? `Task marked as ${newStatus}` : "Task status will sync when you reconnect.", variant: "default" });
    } catch (error) {
      console.error("Update task error:", error);
      toast({ title: "Error", description: "Failed to update task", variant: "destructive" });
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    try {
      if (!isOnline || taskId.startsWith("local-")) {
        await enqueueOfflineOperation({
          userId: user!.id, operationId: "project-task-delete-" + taskId,
          entity: "project", action: "delete-task", recordId: taskId,
          payload: { taskId, projectId: selectedProject?.id },
        });
      } else {
        try {
          await apiRequest("DELETE", `/api/tasks/${taskId}`, {});
        } catch {
          await enqueueOfflineOperation({ userId: user!.id, operationId: "project-task-delete-" + taskId, entity: "project", action: "delete-task", recordId: taskId, payload: { taskId, projectId: selectedProject?.id } });
        }
      }
      const updatedTasks = tasks.filter(t => t.id !== taskId);
      setTasks(updatedTasks);
      if (selectedProject?.id) await putLocalRecord(user!.id, "projectTasks", selectedProject.id, updatedTasks);
      toast({ title: isOnline ? "Success" : "Saved on this device", description: isOnline ? "Task deleted" : "Task deletion will sync when you reconnect.", variant: "default" });
    } catch (error) {
      console.error("Delete task error:", error);
      toast({ title: "Error", description: "Failed to delete task", variant: "destructive" });
    }
  };

  if (authLoading || !user) {
    return <div className="flex items-center justify-center min-h-screen">Loading...</div>;
  }

  const completedCount = tasks.filter(t => t.status === "completed").length;
  const totalCount = tasks.length;

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-primary/5">
      {/* Header */}
      <header className="sticky top-0 z-50 backdrop-blur-xl bg-background/80 border-b border-primary/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <div className="flex items-center gap-4">
              <Button variant="ghost" size="icon" asChild className="hover-elevate" data-testid="button-back">
                <Link href="/dashboard">
                  <ArrowLeft className="h-5 w-5" />
                </Link>
              </Button>
              <div className="flex items-center gap-3">
                <FolderOpen className="h-6 w-6 text-primary" />
                <h1 className="text-2xl font-bold">Project Workspace</h1>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button 
                variant="ghost" 
                size="icon" 
                onClick={() => setShowInstructions(true)}
                data-testid="button-help"
              >
                <HelpCircle className="h-5 w-5" />
              </Button>
              <Button variant="outline" size="sm" asChild><Link href="/offline-library"><FolderOpen className="h-4 w-4 mr-1" /> Offline files</Link></Button>\n              <ThemeToggle />
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {!isOnline && <div role="status" className="mb-5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">Offline mode: projects and tasks are loaded from this device. Your changes are saved locally and queued for sync.</div>}
        {/* Create New Project Section */}
        <Card className="mb-8 hover-elevate">
          <CardHeader>
            <CardTitle>Create New Project</CardTitle>
            <CardDescription>Start organizing your work with a new project</CardDescription>
          </CardHeader>
          <CardContent className="flex gap-2">
            <Input
              placeholder="Enter project name (e.g., Physics Study, Math Notes)..."
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              onKeyPress={(e) => e.key === "Enter" && handleCreateProject()}
              data-testid="input-new-project"
              className="flex-1"
            />
            <Button 
              onClick={handleCreateProject}
              data-testid="button-create-project"
              className="min-w-32"
            >
              <Plus className="h-4 w-4 mr-2" />
              Create Project
            </Button>
          </CardContent>
        </Card>

        {/* Projects Grid */}
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
          {projects.length === 0 ? (
            <Card className="md:col-span-2 lg:col-span-3 hover-elevate">
              <CardContent className="pt-6 text-center text-muted-foreground">
                <FolderOpen className="h-12 w-12 mx-auto mb-2 opacity-50" />
                <p>No projects yet. Create one to get started!</p>
              </CardContent>
            </Card>
          ) : (
            projects.map((project) => (
              <Card 
                key={project.id}
                className={`hover-elevate cursor-pointer transition-all ${
                  selectedProject?.id === project.id ? 'border-primary border-2' : ''
                }`}
                onClick={() => {
                  setSelectedProject(project);
                  loadProjectTasks(project.id);
                }}
                data-testid={`card-project-${project.id}`}
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-semibold text-lg flex-1">{project.name}</h3>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteProject(project.id);
                      }}
                      data-testid={`button-delete-project-${project.id}`}
                      className="h-8 w-8 p-0"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </CardHeader>

                <CardContent>
                  <Badge variant="secondary" className="mb-2">
                    {totalCount} tasks
                  </Badge>
                </CardContent>
              </Card>
            ))
          )}
        </div>

        {/* Selected Project Tasks */}
        {selectedProject && (
          <Card className="hover-elevate">
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>{selectedProject.name} - Tasks</CardTitle>
                  <CardDescription>
                    {completedCount} of {totalCount} tasks completed
                  </CardDescription>
                </div>
                {totalCount > 0 && (
                  <Badge variant="outline" className="text-lg">
                    {Math.round((completedCount / totalCount) * 100)}%
                  </Badge>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {/* Add New Task */}
              <div className="flex gap-2">
                <Input
                  placeholder="Add a new task (e.g., Review Chapter 5)..."
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  onKeyPress={(e) => e.key === "Enter" && handleCreateTask()}
                  data-testid="input-new-task"
                  className="flex-1"
                />
                <Button 
                  onClick={handleCreateTask}
                  data-testid="button-add-task"
                >
                  <Plus className="h-4 w-4 mr-2" />
                  Add
                </Button>
              </div>

              {/* Tasks List */}
              <div className="space-y-2 mt-6">
                {tasks.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    <p>No tasks yet. Add one to get started!</p>
                  </div>
                ) : (
                  tasks.map((task) => (
                    <div 
                      key={task.id}
                      className="p-4 bg-secondary/30 rounded-lg flex items-center gap-3 hover-elevate group transition-all"
                      data-testid={`task-item-${task.id}`}
                    >
                      <button
                        onClick={() => handleToggleTask(task.id, task.status)}
                        className="flex-shrink-0 hover-elevate disabled:opacity-50"
                        data-testid={`button-toggle-task-${task.id}`}
                      >
                        {task.status === "completed" ? (
                          <CheckCircle2 className="h-6 w-6 text-green-500" />
                        ) : (
                          <Circle className="h-6 w-6 text-muted-foreground" />
                        )}
                      </button>
                      
                      <span 
                        className={`flex-1 font-medium ${
                          task.status === "completed" 
                            ? "text-muted-foreground line-through" 
                            : "text-foreground"
                        }`}
                      >
                        {task.title}
                      </span>

                      <Badge 
                        variant={task.status === "completed" ? "default" : "secondary"}
                        className="text-xs"
                      >
                        {task.status}
                      </Badge>

                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDeleteTask(task.id)}
                        data-testid={`button-delete-task-${task.id}`}
                        className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {!selectedProject && projects.length > 0 && (
          <Card className="hover-elevate">
            <CardContent className="pt-6 text-center text-muted-foreground">
              <p>Select a project above to view and manage its tasks</p>
            </CardContent>
          </Card>
        )}
      </main>

      {/* Instructions Modal */}
      <Dialog open={showInstructions} onOpenChange={setShowInstructions}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Project Workspace Guide</DialogTitle>
            <DialogDescription>Learn how to use this workspace to organize your studies</DialogDescription>
          </DialogHeader>

          <div className="space-y-6">
            {/* Step 1 */}
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <Badge className="text-lg">1</Badge>
                <h3 className="font-semibold text-lg">Create a Project</h3>
              </div>
              <p className="text-sm text-muted-foreground ml-10">
                Enter a project name (like "Physics Study Guide" or "Math Homework") in the input field and click "Create Project". This will be your workspace for organizing related tasks.
              </p>
            </div>

            {/* Step 2 */}
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <Badge className="text-lg">2</Badge>
                <h3 className="font-semibold text-lg">Select a Project</h3>
              </div>
              <p className="text-sm text-muted-foreground ml-10">
                Click on any project card in the grid to select it. The selected project will appear highlighted. Its tasks will display below.
              </p>
            </div>

            {/* Step 3 */}
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <Badge className="text-lg">3</Badge>
                <h3 className="font-semibold text-lg">Add Tasks</h3>
              </div>
              <p className="text-sm text-muted-foreground ml-10">
                Type a task name (like "Review Chapter 5" or "Complete Practice Problems") in the task input and press Enter or click "Add". Tasks help you break down your project into smaller, manageable pieces.
              </p>
            </div>

            {/* Step 4 */}
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <Badge className="text-lg">4</Badge>
                <h3 className="font-semibold text-lg">Track Progress</h3>
              </div>
              <p className="text-sm text-muted-foreground ml-10">
                Click the circle icon next to a task to mark it as complete. Completed tasks will show a green checkmark. Your progress percentage displays at the top.
              </p>
            </div>

            {/* Step 5 */}
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <Badge className="text-lg">5</Badge>
                <h3 className="font-semibold text-lg">Delete Tasks or Projects</h3>
              </div>
              <p className="text-sm text-muted-foreground ml-10">
                Hover over a task to see the delete button, or click the trash icon on a project card to remove it. Deleted items cannot be recovered.
              </p>
            </div>

            {/* Tips */}
            <div className="bg-primary/10 p-4 rounded-lg space-y-2">
              <h4 className="font-semibold">Tips for Best Results:</h4>
              <ul className="text-sm text-muted-foreground space-y-1 ml-4">
                <li>• Use clear, descriptive project names (e.g., "Biology Semester" not "Bio")</li>
                <li>• Break large tasks into smaller, actionable items</li>
                <li>• Update task status regularly to track your progress</li>
                <li>• Create new projects for each subject or exam to stay organized</li>
              </ul>
            </div>
          </div>

          <Button 
            onClick={() => setShowInstructions(false)}
            className="w-full"
            data-testid="button-close-instructions"
          >
            Got it!
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
