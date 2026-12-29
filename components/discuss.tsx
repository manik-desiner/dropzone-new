"use client";
import TeamPanel from "./team";
import TeamChat from "./chat";
import { VoiceBar } from "./voice";

// Team Discussion: the Squad team panel (create / join a team, Start
// planning) followed by the live squad chat once the player is in a team.
export default function Discuss({
  user,
  onLogin,
  onPlan,
  onPlanBack,
}: {
  user: { id: string; name: string } | null;
  onLogin: () => void;
  onPlan: () => void;
  // Back to Team Discussion without handing over (Start planning refused).
  onPlanBack: () => void;
}) {
  return (
    <div className="discuss">
      <TeamPanel
        user={user}
        onLogin={onLogin}
        onPlan={onPlan}
        onPlanBack={onPlanBack}
      />
      <VoiceBar />
      <TeamChat user={user} />
    </div>
  );
}
