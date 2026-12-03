import React, { useState } from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import { formatLevel } from "@/lib/access";

// Bulk delete: removes every question that belongs to the chosen course.
export default function DeleteQuestionsByCourseDialog({ open, onOpenChange, courses, departments, questions, onDeleted }) {
  const { toast } = useToast();
  const [dept, setDept] = useState("");
  const [level, setLevel] = useState("");
  const [courseId, setCourseId] = useState("");
  const [deleting, setDeleting] = useState(false);

  const levelsOf = (deptId) => departments.find((d) => d.id === deptId)?.levels || [];
  const course = courses.find((c) => c.id === courseId);
  const count = courseId ? questions.filter((q) => q.course_id === courseId).length : 0;

  const handleDelete = async () => {
    if (!courseId) return;
    setDeleting(true);
    try {
      await base44.entities.Question.deleteMany({ course_id: courseId });
      await base44.entities.Course.update(courseId, { question_count: 0 });
      toast({ title: `${count} question${count === 1 ? "" : "s"} deleted from ${course?.code || "course"}` });
      setDept("");
      setLevel("");
      setCourseId("");
      onOpenChange(false);
      onDeleted();
    } catch (err) {
      toast({ title: "Failed to delete questions", description: err.message || "Please try again", variant: "destructive" });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete questions by course</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-medium mb-1 block">Department</label>
              <Select value={dept} onValueChange={(v) => { setDept(v); setLevel(""); setCourseId(""); }}>
                <SelectTrigger><SelectValue placeholder="Select department" /></SelectTrigger>
                <SelectContent>
                  {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm font-medium mb-1 block">Level</label>
              <Select value={level} onValueChange={(v) => { setLevel(v); setCourseId(""); }} disabled={!dept}>
                <SelectTrigger><SelectValue placeholder="Select level" /></SelectTrigger>
                <SelectContent>
                  {levelsOf(dept).map((l) => <SelectItem key={l} value={l}>{formatLevel(l)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <label className="text-sm font-medium mb-1 block">Course</label>
            <Select value={courseId} onValueChange={setCourseId} disabled={!dept || !level}>
              <SelectTrigger><SelectValue placeholder={dept && level ? "Select course" : "Select department and level first"} /></SelectTrigger>
              <SelectContent>
                {courses
                  .filter((c) => c.department_id === dept && c.level === level)
                  .map((c) => <SelectItem key={c.id} value={c.id}>{c.code} — {c.title}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {courseId && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-3 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
              <p className="text-sm text-red-700">
                {count === 0
                  ? `No questions found for ${course?.code}.`
                  : `All ${count} question${count === 1 ? "" : "s"} in ${course?.code} will be permanently deleted. This cannot be undone.`}
              </p>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            onClick={handleDelete}
            disabled={!courseId || count === 0 || deleting}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90 gap-2"
          >
            {deleting ? "Deleting..." : <><Trash2 className="w-4 h-4" /> Delete {count > 0 ? count : ""}</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}