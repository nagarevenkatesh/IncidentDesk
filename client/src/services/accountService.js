import { changePassword as changePasswordRequest, mutateApi } from './authService.js';

export async function updateMyProfile(profile) {
  return (await mutateApi('patch', '/auth/profile', profile)).user;
}

export function changeMyPassword(passwords) {
  return changePasswordRequest(passwords);
}
