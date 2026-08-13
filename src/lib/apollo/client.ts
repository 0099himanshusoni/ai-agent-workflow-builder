import { ApolloLink, HttpLink, split } from "@apollo/client";
import {
  ApolloClient,
  InMemoryCache,
} from "@apollo/client-integration-nextjs";
import { setContext } from "@apollo/client/link/context";
import { GraphQLWsLink } from "@apollo/client/link/subscriptions";
import { getMainDefinition, Observable } from "@apollo/client/utilities";
import { createClient as createWsClient } from "graphql-ws";
import { nhost } from "@/lib/nhost/client";
import { isNhostConfigured } from "@/lib/nhost/env";

export const NHOST_NOT_CONFIGURED_MESSAGE =
  "Nhost is not configured. Set NEXT_PUBLIC_NHOST_SUBDOMAIN and NEXT_PUBLIC_NHOST_REGION in .env.local (see .env.example).";

function authorizationHeaders(): Record<string, string> {
  const session = nhost.getUserSession();
  return session?.accessToken
    ? { authorization: `Bearer ${session.accessToken}` }
    : {};
}

const nhostAuthLink = setContext((_, { headers }) => ({
  headers: {
    ...headers,
    ...authorizationHeaders(),
  },
}));

const unconfiguredLink = new ApolloLink(
  () =>
    new Observable((observer) => {
      observer.error(new Error(NHOST_NOT_CONFIGURED_MESSAGE));
    })
);

function toWebSocketUrl(httpUrl: string): string {
  return httpUrl.replace(/^http/, "ws");
}

export function makeClient() {
  if (!isNhostConfigured()) {
    return new ApolloClient({
      cache: new InMemoryCache(),
      link: unconfiguredLink,
    });
  }

  const httpLink = new HttpLink({ uri: nhost.graphql.url });
  const wsLink = new GraphQLWsLink(
    createWsClient({
      url: toWebSocketUrl(nhost.graphql.url),
      connectionParams: () => ({ headers: authorizationHeaders() }),
    })
  );

  const link = split(
    ({ query }) => {
      const definition = getMainDefinition(query);
      return (
        definition.kind === "OperationDefinition" &&
        definition.operation === "subscription"
      );
    },
    wsLink,
    nhostAuthLink.concat(httpLink)
  );

  return new ApolloClient({
    cache: new InMemoryCache(),
    link,
  });
}