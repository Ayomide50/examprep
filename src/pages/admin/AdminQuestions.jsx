import React, { useState, useEffect } from "react";
import { base44 } from "@/api/base44Client";
import { HelpCircle, Plus, Search, Pencil, Trash2, Upload, ChevronDown, FileDown, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/use-toast";
import { formatLevel } from "@/lib/access";
import { parseCsv } from "@/lib/csv";
import DeleteQuestionsByCourseDialog from "@/components/admin/DeleteQuestionsByCourseDialog";

const emptyForm = {
  question_text: "", course_id: "", course_code: "", option_a: "", option_b: "", option_c: "", option_d: "",
  correct_answer: "A", explanation: "", difficulty: "medium", is_free_trial: false, is_active: true,
};

export default function AdminQuestions() {
  const { toast } = useToast();
  const [questions, setQuestions] = useState([]);
  const [courses, setCourses] = useState([]);
  const [search, setSearch] = useState("");
  const [filterCourse, setFilterCourse] = useState("all");
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [showUpload, setShowUpload] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState("");
  const [departments, setDepartments] = useState([]);
  const [filterDept, setFilterDept] = useState("all");
  const [filterLevel, setFilterLevel] = useState("all");
  const [formDept, setFormDept] = useState("");
  const [formLevel, setFormLevel] = useState("");
  const [uploadDept, setUploadDept] = useState("");
  const [uploadLevel, setUploadLevel] = useState("");
  const [showDeleteByCourse, setShowDeleteByCourse] = useState(false);

  const syncCourseCount = async (courseId) => {
    if (!courseId) return;
    const total = await base44.entities.Question.count({ course_id: courseId, is_active: true });
    await base44.entities.Course.update(courseId, { question_count: total });
  };

  const load = async () => {
    const [c, d] = await Promise.all([
      base44.entities.Course.list("-created_date", 200),
      base44.entities.Department.list("-created_date", 100),
    ]);
    // Load ALL questions in batches so counts are accurate
    let q = [];
    let skip = 0;
    while (true) {
      const batch = await base44.entities.Question.list("-created_date", 1000, skip);
      q = q.concat(batch);
      if (batch.length < 1000) break;
      skip += 1000;
    }
    setQuestions(q);
    setCourses(c);
    setDepartments(d);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const handleSave = async () => {
    if (!form.question_text || !form.course_id || !form.option_a) {
      toast({ title: "Missing fields", description: "Question text, course, and option A are required", variant: "destructive" });
      return;
    }
    setSaving(true);
    const course = courses.find((c) => c.id === form.course_id);
    const data = { ...form, course_code: course?.code || "" };
    try {
      if (editing) {
        const oldCourseId = editing.course_id;
        await base44.entities.Question.update(editing.id, data);
        toast({ title: "Question updated" });
        await syncCourseCount(form.course_id);
        if (oldCourseId && oldCourseId !== form.course_id) await syncCourseCount(oldCourseId);
      } else {
        await base44.entities.Question.create(data);
        toast({ title: "Question created" });
        await syncCourseCount(form.course_id);
      }
    } catch (err) {
      toast({ title: "Error saving question", description: err.message || "Please try again", variant: "destructive" });
    }
    setSaving(false);
    setShowForm(false);
    setEditing(null);
    setForm(emptyForm);
    load();
  };

  const handleEdit = (q) => {
    setEditing(q);
    setForm({
      question_text: q.question_text, course_id: q.course_id, course_code: q.course_code || "",
      option_a: q.option_a, option_b: q.option_b, option_c: q.option_c, option_d: q.option_d,
      correct_answer: q.correct_answer, explanation: q.explanation || "", difficulty: q.difficulty || "medium",
      is_free_trial: q.is_free_trial || false, is_active: q.is_active !== false,
    });
    const qc = courses.find((c) => c.id === q.course_id);
    setFormDept(qc?.department_id || "");
    setFormLevel(qc?.level || "");
    setShowForm(true);
  };

  const handleDelete = async (id) => {
    const question = questions.find((q) => q.id === id);
    await base44.entities.Question.delete(id);
    toast({ title: "Question deleted" });
    if (question?.course_id) await syncCourseCount(question.course_id);
    load();
  };

  const handleFileUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;
    if (!uploadDept || !uploadLevel) {
      toast({ title: "Select department and level first", variant: "destructive" });
      return;
    }
    setUploading(true);

    // Normalize course codes for tolerant matching (case + whitespace insensitive)
    const normalize = (s) => (s || "").trim().toUpperCase().replace(/\s+/g, " ");
    const courseByNorm = {};
    courses
      .filter((c) => c.department_id === uploadDept && c.level === uploadLevel)
      .forEach((c) => { courseByNorm[normalize(c.code)] = c; });

    const json_schema = {
      type: "array",
      items: {
        type: "object",
        properties: {
          question_text: { type: "string" },
          course_code: { type: "string" },
          option_a: { type: "string" },
          option_b: { type: "string" },
          option_c: { type: "string" },
          option_d: { type: "string" },
          correct_answer: { type: "string" },
          explanation: { type: "string" },
          difficulty: { type: "string" },
        },
      },
    };

    let created = 0;
    let skipped = 0;
    const skippedCodes = new Set();
    const affectedCourses = new Set();
    const failedFiles = [];
    let importedFiles = 0;

    const pickFields = (item) => ({
      question_text: item.question_text,
      course_code: item.course_code,
      option_a: item.option_a,
      option_b: item.option_b,
      option_c: item.option_c,
      option_d: item.option_d,
      correct_answer: item.correct_answer,
      explanation: item.explanation,
      difficulty: item.difficulty,
    });

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setUploadProgress(`Importing ${i + 1} of ${files.length}: ${file.name}`);
      try {
        let items = [];
        const isCsv = /\.csv$/i.test(file.name) || file.type.includes("csv");

        if (isCsv) {
          // CSV rows are read directly, so the file size is not limited by the extraction step.
          items = parseCsv(await file.text()).map(pickFields);
        } else {
          const { file_uri } = await base44.integrations.Core.UploadPrivateFile({ file });
          const extracted = await base44.integrations.Core.ExtractDataFromUploadedFile({ file_url: file_uri, json_schema });

          if (extracted.status !== "success" || !extracted.output) {
            failedFiles.push(file.name);
            continue;
          }

          const output = Array.isArray(extracted.output) ? extracted.output : [extracted.output];
          items = output.map(pickFields);
        }

        const toCreate = [];
        for (const item of items) {
          const course = courseByNorm[normalize(item.course_code)];
          if (course && item.question_text) {
            toCreate.push({
              ...item,
              course_id: course.id,
              correct_answer: (item.correct_answer || "A").toUpperCase().charAt(0),
              difficulty: item.difficulty || "medium",
              is_active: true,
              is_free_trial: false,
            });
            affectedCourses.add(course.id);
          } else {
            skipped++;
            if (item.course_code) skippedCodes.add(item.course_code);
          }
        }

        const BATCH_SIZE = 100;
        for (let start = 0; start < toCreate.length; start += BATCH_SIZE) {
          const chunk = toCreate.slice(start, start + BATCH_SIZE);
          await base44.entities.Question.bulkCreate(chunk);
          created += chunk.length;
          setUploadProgress(`Saving ${file.name}: ${Math.min(start + BATCH_SIZE, toCreate.length)} of ${toCreate.length} questions`);
        }

        if (toCreate.length > 0) importedFiles++;
      } catch (err) {
        failedFiles.push(file.name);
      }
    }

    for (const cid of affectedCourses) await syncCourseCount(cid);

    if (created > 0) {
      toast({
        title: `${created} questions imported from ${importedFiles} file${importedFiles === 1 ? "" : "s"}`,
        description: [
          skipped ? `${skipped} rows skipped` : null,
          failedFiles.length ? `Could not read: ${failedFiles.join(", ")}` : null,
        ].filter(Boolean).join(" · ") || undefined,
      });
      load();
    } else {
      toast({
        title: "No questions imported",
        description: skippedCodes.size
          ? `Course codes not found: ${[...skippedCodes].slice(0, 5).join(", ")}. Make sure they match your course codes exactly.`
          : failedFiles.length
            ? `Could not read: ${failedFiles.join(", ")}`
            : "Make sure each row has a question_text and course_code.",
        variant: "destructive",
      });
    }

    setUploading(false);
    setUploadProgress("");
    setShowUpload(false);
  };

  const handleDownloadTemplate = () => {
    const headers = ["question_text", "course_code", "option_a", "option_b", "option_c", "option_d", "correct_answer", "explanation", "difficulty"];
    const sampleRow = ["What is 2 + 2?", "ACC 111", "3", "4", "5", "6", "B", "2 + 2 equals 4", "easy"];
    const csv = [headers.join(","), sampleRow.map((v) => `"${v}"`).join(",")].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "questions_template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const courseMap = Object.fromEntries(courses.map((c) => [c.id, c]));
  const levelsOf = (deptId) => departments.find((d) => d.id === deptId)?.levels || [];

  const filtered = questions.filter((q) => {
    const matchSearch = q.question_text.toLowerCase().includes(search.toLowerCase());
    const matchCourse = filterCourse === "all" || q.course_id === filterCourse;
    const qc = courseMap[q.course_id];
    const matchDept = filterDept === "all" || qc?.department_id === filterDept;
    const matchLevel = filterLevel === "all" || qc?.level === filterLevel;
    return matchSearch && matchCourse && matchDept && matchLevel;
  });

  // Downloads the questions currently shown (all of them when no filter is applied).
  const handleExport = () => {
    const headers = ["question_text", "course_code", "department", "level", "option_a", "option_b", "option_c", "option_d", "correct_answer", "explanation", "difficulty", "is_free_trial", "is_active"];
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = filtered.map((q) => {
      const c = courseMap[q.course_id];
      return [
        q.question_text, q.course_code || c?.code || "", c?.department_name || "", c?.level || "",
        q.option_a, q.option_b, q.option_c, q.option_d, q.correct_answer, q.explanation || "",
        q.difficulty || "medium", q.is_free_trial ? "yes" : "no", q.is_active === false ? "no" : "yes",
      ].map(esc).join(",");
    });
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `questions-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast({ title: `${filtered.length} questions exported` });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="w-8 h-8 border-4 border-muted border-t-primary rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-bold">Questions</h1>
          <p className="text-muted-foreground mt-1">{questions.length} total questions</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="rounded-full gap-2" onClick={handleDownloadTemplate}>
            <FileDown className="w-4 h-4" /> <span className="hidden sm:inline">Template</span>
          </Button>
          <Button variant="outline" className="rounded-full gap-2" onClick={handleExport} disabled={filtered.length === 0}>
            <Download className="w-4 h-4" /> <span className="hidden sm:inline">Download</span>
          </Button>
          <Button variant="outline" className="rounded-full gap-2" onClick={() => setShowUpload(true)}>
            <Upload className="w-4 h-4" /> Import
          </Button>
          <Button
            variant="outline"
            className="rounded-full gap-2 text-destructive border-destructive/30 hover:bg-destructive/5 hover:text-destructive"
            onClick={() => setShowDeleteByCourse(true)}
          >
            <Trash2 className="w-4 h-4" /> <span className="hidden sm:inline">Delete by Course</span>
          </Button>
          <Button className="rounded-full gap-2" onClick={() => { setEditing(null); setForm(emptyForm); setFormDept(""); setFormLevel(""); setShowForm(true); }}>
            <Plus className="w-4 h-4" /> Add Question
          </Button>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input placeholder="Search questions..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10 rounded-full" />
        </div>
        <Select value={filterDept} onValueChange={(v) => { setFilterDept(v); setFilterLevel("all"); setFilterCourse("all"); }}>
          <SelectTrigger className="w-full sm:w-48 rounded-full">
            <SelectValue placeholder="All Departments" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Departments</SelectItem>
            {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filterLevel} onValueChange={(v) => { setFilterLevel(v); setFilterCourse("all"); }}>
          <SelectTrigger className="w-full sm:w-36 rounded-full">
            <SelectValue placeholder="All Levels" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Levels</SelectItem>
            {(filterDept === "all"
              ? [...new Set(courses.map((c) => c.level).filter(Boolean))].sort()
              : levelsOf(filterDept)
            ).map((l) => (
              <SelectItem key={l} value={l}>{formatLevel(l)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filterCourse} onValueChange={setFilterCourse}>
          <SelectTrigger className="w-full sm:w-48 rounded-full">
            <SelectValue placeholder="All Courses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Courses</SelectItem>
            {courses
              .filter((c) => (filterDept === "all" || c.department_id === filterDept) && (filterLevel === "all" || c.level === filterLevel))
              .map((c) => (
                <SelectItem key={c.id} value={c.id}>{c.code} — {c.title}</SelectItem>
              ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        {filtered.slice(0, 50).map((q) => (
          <div key={q.id} className="bg-card border border-border/60 rounded-xl p-4 flex items-start justify-between gap-4">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-mono text-muted-foreground">{q.course_code}</span>
                {q.is_free_trial && <span className="text-xs bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">Free</span>}
                <span className={`text-xs px-1.5 py-0.5 rounded ${q.difficulty === "easy" ? "bg-green-100 text-green-700" : q.difficulty === "hard" ? "bg-red-100 text-red-700" : "bg-blue-100 text-blue-700"}`}>
                  {q.difficulty}
                </span>
              </div>
              <p className="text-sm line-clamp-2">{q.question_text}</p>
              <p className="text-xs text-muted-foreground mt-1">Answer: {q.correct_answer}</p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button onClick={() => handleEdit(q)} className="p-2 hover:bg-muted rounded-lg">
                <Pencil className="w-3.5 h-3.5 text-muted-foreground" />
              </button>
              <button onClick={() => handleDelete(q.id)} className="p-2 hover:bg-red-50 rounded-lg">
                <Trash2 className="w-3.5 h-3.5 text-red-500" />
              </button>
            </div>
          </div>
        ))}
        {filtered.length > 50 && <p className="text-center text-sm text-muted-foreground py-4">Showing 50 of {filtered.length} questions</p>}
        {filtered.length === 0 && <p className="text-center text-muted-foreground py-8">No questions found</p>}
      </div>

      {/* Question form dialog */}
      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Question" : "Add Question"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-sm font-medium mb-1 block">Department</label>
                <Select value={formDept} onValueChange={(v) => { setFormDept(v); setFormLevel(""); setForm({ ...form, course_id: "" }); }}>
                  <SelectTrigger><SelectValue placeholder="Select department" /></SelectTrigger>
                  <SelectContent>
                    {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-sm font-medium mb-1 block">Level</label>
                <Select value={formLevel} onValueChange={(v) => { setFormLevel(v); setForm({ ...form, course_id: "" }); }} disabled={!formDept}>
                  <SelectTrigger><SelectValue placeholder="Select level" /></SelectTrigger>
                  <SelectContent>
                    {levelsOf(formDept).map((l) => <SelectItem key={l} value={l}>{formatLevel(l)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <label className="text-sm font-medium mb-1 block">Course</label>
              <Select value={form.course_id} onValueChange={(v) => setForm({ ...form, course_id: v })} disabled={!formDept || !formLevel}>
                <SelectTrigger><SelectValue placeholder={formDept && formLevel ? "Select course" : "Select department and level first"} /></SelectTrigger>
                <SelectContent>
                  {courses
                    .filter((c) => c.department_id === formDept && c.level === formLevel)
                    .map((c) => <SelectItem key={c.id} value={c.id}>{c.code} — {c.title}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm font-medium mb-1 block">Question</label>
              <Textarea rows={3} value={form.question_text} onChange={(e) => setForm({ ...form, question_text: e.target.value })} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {["A", "B", "C", "D"].map((key) => (
                <div key={key}>
                  <label className="text-sm font-medium mb-1 block">Option {key}</label>
                  <Input
                    value={form[`option_${key.toLowerCase()}`]}
                    onChange={(e) => setForm({ ...form, [`option_${key.toLowerCase()}`]: e.target.value })}
                  />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-sm font-medium mb-1 block">Correct Answer</label>
                <Select value={form.correct_answer} onValueChange={(v) => setForm({ ...form, correct_answer: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {["A", "B", "C", "D"].map((k) => <SelectItem key={k} value={k}>Option {k}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-sm font-medium mb-1 block">Difficulty</label>
                <Select value={form.difficulty} onValueChange={(v) => setForm({ ...form, difficulty: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="easy">Easy</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="hard">Hard</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <label className="text-sm font-medium mb-1 block">Explanation</label>
              <Textarea rows={3} value={form.explanation} onChange={(e) => setForm({ ...form, explanation: e.target.value })} />
            </div>
            <div className="flex items-center gap-3">
              <Switch checked={form.is_free_trial} onCheckedChange={(v) => setForm({ ...form, is_free_trial: v })} />
              <span className="text-sm">Include in Free Trial</span>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowForm(false)}>Cancel</Button>
            <Button onClick={handleSave} disabled={saving}>{saving ? "Saving..." : editing ? "Update" : "Create"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Upload dialog */}
      <Dialog open={showUpload} onOpenChange={setShowUpload}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Import Questions</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Download the template first, fill it with your questions, then upload it. You can select several files at once — every file is read and imported together. Columns: question_text, course_code, option_a, option_b, option_c, option_d, correct_answer, explanation, difficulty
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-sm font-medium mb-1 block">Department</label>
                <Select value={uploadDept} onValueChange={(v) => { setUploadDept(v); setUploadLevel(""); }}>
                  <SelectTrigger><SelectValue placeholder="Select department" /></SelectTrigger>
                  <SelectContent>
                    {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-sm font-medium mb-1 block">Level</label>
                <Select value={uploadLevel} onValueChange={setUploadLevel} disabled={!uploadDept}>
                  <SelectTrigger><SelectValue placeholder="Select level" /></SelectTrigger>
                  <SelectContent>
                    {levelsOf(uploadDept).map((l) => <SelectItem key={l} value={l}>{formatLevel(l)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <Input type="file" multiple accept=".csv,.xlsx,.xls" onChange={handleFileUpload} disabled={uploading || !uploadDept || !uploadLevel} />
            {uploading && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <div className="w-4 h-4 border-2 border-muted border-t-primary rounded-full animate-spin" />
                {uploadProgress || "Importing questions..."}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <DeleteQuestionsByCourseDialog
        open={showDeleteByCourse}
        onOpenChange={setShowDeleteByCourse}
        courses={courses}
        departments={departments}
        questions={questions}
        onDeleted={load}
      />
    </div>
  );
}