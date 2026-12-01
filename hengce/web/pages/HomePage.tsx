import React from "react";
import {HomeDashboard} from "../HomeDashboard";
export default function HomePage(ctx) {
  const { s, names, role, go, showMetric, d, goals, orgName, person, canWrite, safe, showGoal, manageBindings, observation, review } = ctx;
  return (
      <HomeDashboard key={s.userId} account={s} roleLabel={names[role]} navigate={go} openMetric={showMetric} d={d} goals={goals} orgName={orgName} person={person} role={role} canWrite={canWrite} show={g=>safe(()=>showGoal(g))()} manageBindings={manageBindings} observe={observation} review={review}/>
  );
}
