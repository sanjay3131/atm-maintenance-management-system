export const sanitizeUser = (user) => {
  const safeUser = user.toObject();

  delete safeUser.password;
  delete safeUser.refreshToken;
  delete safeUser.authVersion;

  return safeUser;
};
