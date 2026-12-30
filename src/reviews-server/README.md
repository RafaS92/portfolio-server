# Recommendation service

From the portfolio-server root, run `npm ci` with Node 22.13+. Configure the service environment using `src/reviews-server/.env.example` as a template for `src/reviews-server/.env`. Set `REVIEWS_ALLOWED_ORIGINS` to the permitted browser origins and `INVITE_BASE_URL` to the portfolio URL.

## Local reviews photo uploads

Run `npm run reviews:server` from the portfolio-server root alongside the portfolio frontend and open
`http://127.0.0.1:3000/reviews`. The independent reviews server listens on
`127.0.0.1:3002` and reads `OPENAI_API_KEY` and `IMAGE_MODEL` from the local
`src/reviews-server/.env`. Only this service needs to be running alongside the frontend for
photo generation.

## AWS review submissions

The standalone reviews server uses the AWS `Reviews` table in `us-east-1`
with a String partition key named `reviewId`. For local development, set
`AWS_PROFILE=reviews-local-dev` and `AWS_REGION=us-east-1` in `src/reviews-server/.env`. Use AWS CLI v2 to sign
in with the IAM user and start the server:

```sh
aws login --profile reviews-local-dev --region us-east-1
npm run reviews:server
```

Submit from `/reviews`, copy the `reviewId` from the Network response for
`POST /api/submissions`, and look up that key in the DynamoDB console under **Reviews → Explore table items**.

Submit saves the original, then calls OpenAI using the server-side
`TRANSLATION_MODEL` (default `gpt-4.1-mini`). The receipt includes
`translationStatus`. Inspect the record for `original`, `sourceLanguage`,
`content.en`, and `content.es`. Approval stays pending. If translation fails,
the submission is still accepted. Retry using the same review ID:

```sh
npm run reviews:retry-translation -- <reviewId>
```

## Order a recommendation

In DynamoDB, open the recommendation item in the `Reviews` table and edit
its top-level `order` attribute as a **Number**. Use `1` for the first group,
`2` for the middle group, or `3` for the last group. New recommendations
start at `2`. The server also reads a missing or invalid value as `2`.

## Public testimonials

The homepage calls `GET /api/testimonials?lang=en` or `?lang=es`.
Only recommendation records with the top-level string `status` set to
`approved` are eligible. New submissions remain pending until reviewed.
The response contains a `testimonials` array with at most ten entries, ordered
by priority group, then oldest submission, then review ID. It uses the original
text when the requested translation is unavailable. An empty list hides the
section on the homepage. The service identity needs `dynamodb:Scan` on
the Reviews table. The existing partition key requires scanning all pages
before the first ten can be selected globally.

## Issue a review invitation

From the repository root, run `npm run --silent reviews:invite` with your
AWS profile signed in. Each run creates one unused invitation in the
`Reviews` table and prints its private link after the write succeeds.
The link uses `INVITE_BASE_URL` from the environment or defaults to
`http://127.0.0.1:3000`. The web servers can be stopped while issuing a link.

In **Reviews → Explore table items**, invitation records have
`type = invitation`, `status = unused`, and a `reviewId` beginning with
`INVITE#` followed by the SHA-256 hash of the token. Keep the printed link
if you need it later. Open the link with the development frontend and reviews server running. Opening
or refreshing checks availability. A valid submission creates a pending review
and marks the invitation used in one DynamoDB transaction. The invitation's
`submittedReviewId` identifies the resulting review. Public routing remains
disabled until the reviews service is deployed.

## Railway deployment

Start the backend with `npm start` and set `NODE_ENV=production`.
Chat and review endpoints share Railway's assigned `PORT`.
Set `CORS_ALLOWED_ORIGINS` to the frontend origin and `INVITE_BASE_URL` to
the frontend URL. Supply AWS credentials with access to the Reviews table,
the AWS region, and the OpenAI and Pinecone settings in the Railway service.
The production API base is `https://portfolio-server-production-00f7.up.railway.app/api`.
The portfolio's review form is currently available in development builds.
