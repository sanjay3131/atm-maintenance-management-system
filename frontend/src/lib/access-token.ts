let accessToken: string | null = null;

export const getAccessToken = () => accessToken;

export const storeAccessToken = (token: string | null) => {
  accessToken = token;
};

export const clearAccessToken = () => {
  accessToken = null;
};
