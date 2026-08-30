docker build --network=host `
  --build-arg NEXT_PUBLIC_HASURA_GRAPHQL_URL="https://graphql-333f98f9a304.hosted.ghaymah.systems/v1/graphql" `
  --build-arg NEXT_PUBLIC_HASURA_ADMIN_SECRET="yjHfpXbYZlSkBbvKjudDOpwDnLAHUuXP" `
  --build-arg NEXT_PUBLIC_BASE_URL="https://studio.muejam.com" `
  --build-arg NEXT_PUBLIC_POSTHOG_KEY="phc_x5UQbsjW3mS6f72tk4xMrU4rZbBcBA9SqAbnjsicKzX5" `
  --build-arg NEXT_PUBLIC_POSTHOG_HOST="https://api.muejam.com" `
  --build-arg NEXT_PUBLIC_WEBSITE_IS_FREE="true" `
  --build-arg HASURA_GRAPHQL_JWT_SECRET='{"type":"HS256","key":"Oq8xmqw0f7XuWtr7dWHL53Gd6NBPN0QnZq4uDqmBCdo"}' `
  -t youssefessa2004/studo:v154 .
