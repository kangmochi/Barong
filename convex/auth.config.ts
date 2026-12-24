/**
 * Convex <-> WorkOS AuthKit JWT verification config.
 * Allows `ctx.auth.getUserIdentity()` to resolve signed-in WorkOS users while
 * keeping unauthenticated guest access working for public Demo Rooms.
 */
const clientId = process.env.WORKOS_CLIENT_ID;

const authConfig = {
  providers: clientId
    ? [
        {
          type: "customJwt" as const,
          issuer: "https://api.workos.com/",
          algorithm: "RS256" as const,
          jwks: `https://api.workos.com/sso/jwks/${clientId}`,
          applicationID: clientId,
        },
        {
          type: "customJwt" as const,
          issuer: `https://api.workos.com/user_management/${clientId}`,
          algorithm: "RS256" as const,
          jwks: `https://api.workos.com/sso/jwks/${clientId}`,
        },
      ]
    : [],
};

export default authConfig;
