// Invitación a un proyecto (plan-frontend F6, tarea 2): solo `email` y `role` (REQ-Z03). El backend
// normaliza el email; el formulario lo recorta para no provocar un 400 evitable.
import { z } from 'zod';

import { INVITE_EMAIL_MAX, PROJECT_ROLES } from '../../domain';
import { projectsTexts } from '../texts';

const t = projectsTexts.invite;

export const inviteMemberSchema = z.object({
  email: z.string().trim().min(1, t.emailRequired).max(INVITE_EMAIL_MAX, t.emailInvalid).pipe(z.email(t.emailInvalid)),
  role: z.enum(PROJECT_ROLES),
});

export type InviteMemberFormInput = z.input<typeof inviteMemberSchema>;
export type InviteMemberValues = z.output<typeof inviteMemberSchema>;

export const INVITE_DEFAULTS: InviteMemberFormInput = { email: '', role: 'member' };
