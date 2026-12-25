import { EMPTY_PROFILE, type InternProfile, type ProfileField, profileFieldText } from '@apg/shared';

/** Edit profile's fields as text (pages/ProfileDialog.tsx). */
export type FormValues = Record<ProfileField, string>;

export function toForm(profile: InternProfile): FormValues {
  const values = {} as FormValues;
  for (const key of Object.keys(EMPTY_PROFILE) as ProfileField[]) values[key] = profileFieldText(profile, key);
  return values;
}

/**
 * The fields HR changed, against what the form opened with. Never against the record as it is now: it is read again
 * behind the open form (hours come in from the sheet, another computer saves), and a field nobody touched here would
 * then look changed and be put back to its old value.
 */
export const changedFields = (opened: FormValues, values: FormValues): ProfileField[] =>
  (Object.keys(values) as ProfileField[]).filter((key) => values[key].trim() !== opened[key].trim());
