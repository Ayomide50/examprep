import React, { useEffect, useState } from "react";
import { GraduationCap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatLevel } from "@/lib/access";
import { fetchDepartmentLevels } from "@/lib/levels";
import { useLevelActivations } from "@/hooks/useLevelActivations";
import LevelStatusList from "@/components/student/LevelStatusList";
import ChangeLevelDialog from "@/components/student/ChangeLevelDialog";

// Current level, per-level activation status and level-change control.
export default function AcademicLevelCard({ profile, onChanged }) {
  const { activations } = useLevelActivations(profile?.user_id);
  const [levels, setLevels] = useState([]);
  const [dialogOpen, setDialogOpen] = useState(false);

  useEffect(() => {
    fetchDepartmentLevels(profile?.department_id).then(setLevels);
  }, [profile?.department_id]);

  return (
    <div className="bg-card border border-border/60 rounded-xl p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h3 className="font-heading font-semibold">Academic Level</h3>
          <p className="text-sm text-muted-foreground mt-0.5">
            {profile?.department_name ? `${profile.department_name} • ` : ""}
            {formatLevel(profile?.level) || "Not set"}
          </p>
        </div>
        <Button variant="outline" className="rounded-full gap-2" onClick={() => setDialogOpen(true)}>
          <GraduationCap className="w-4 h-4" /> Change Academic Level
        </Button>
      </div>

      <LevelStatusList levels={levels} currentLevel={profile?.level} activations={activations} />

      <ChangeLevelDialog
        profile={profile}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onChanged={onChanged}
      />
    </div>
  );
}