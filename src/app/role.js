/**
 * admin: owner or Editor. team: anyone on the People list (Contributors can't be told apart from
 * Viewers by can("data.write") when the root rule is write: admin), or anyone the platform says may
 * write shared data. tv: everyone else — the lab TV account is never added as a person.
 */
export function roleFor({ isOwner, canEdit, canWrite, isPerson }) {
  if (isOwner || canEdit) return 'admin';
  if (isPerson || canWrite === true) return 'team';
  return 'tv';
}
