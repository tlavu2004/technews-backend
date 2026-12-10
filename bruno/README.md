# Test the TechNews API with Bruno

The regression collection covers 48 endpoints under `/api/v1`. The `Suite` folder runs in order, from test account registration through cleanup using the available delete endpoints. Requests pass tokens and IDs through Bruno runtime variables.

## Run the suite

1. Start the backend with a seeded MongoDB replica set and Cloudinary configured. The `Local` environment uses `http://127.0.0.1:3000/api/v1` by default. Update `baseUrl` if the backend uses a different port.
2. Set the following variables in `bruno/.env` or in the Bruno process environment. Git ignores `bruno/.env`.

   | Variable | Seed account |
   | --- | --- |
   | `BRUNO_ADMIN_PASSWORD` | `admin00@technews.com` |
   | `BRUNO_MANAGER_PASSWORD` | `manager00@technews.com` |
   | `BRUNO_USER_PASSWORD` | `user00@technews.com` |

3. In Bruno, open the `bruno` collection, select `Local`, and run the `Suite` folder in order. To use the CLI, run these commands from the repository root.

   ```powershell
   Set-Location bruno
   npx.cmd --yes --package=@usebruno/cli@4.4.0 -- bru run Suite --env Local --bail
   ```

The suite signs in with three seed accounts and follows, then unfollows, `user00` from a new test account. Ban, role change, and account deletion requests use an account created for that run. Use a development or test database and Cloudinary account. An interrupted run may leave test data behind. Notifications and standalone image uploads may remain after a completed run because the API has no corresponding delete endpoints.

## Review access control (PR #5)

Run `Suite` against a backend that includes PR #5. A Manager creates, updates, and deletes categories and tags. An Administrator creates manual notifications, and the recipient lists notifications with their own token. Requests 75–78 expect HTTP 403 when a User tries to create a category, tag, or manual notification, or when an Administrator tries to read another user’s notifications.

## Review thumbnail cleanup (PR #6)

Start a backend that includes PR #6 with a development Cloudinary account. In your local Bruno environment, set `thumbnailReviewToken` to the JWT of a development User and `thumbnailCategoryId` to an ID from `GET /api/v1/categories`. Keep real tokens in local configuration.

Open the `Thumbnail Cleanup` folder and send its five requests in order. Request 01 creates a temporary post with image A. After request 02, verify that image B is absent from the Cloudinary Media Library. Request 03 confirms that the post still uses image A. After request 04, confirm that image A was removed if this was its only reference and that image C loads. Request 05 reads image C’s URL back from the database.

Bruno assertions cover the HTTP responses and the image URL stored on the post. Verify asset deletion in the Cloudinary Media Library. After recording the results, remove the temporary post and image C from the development environment.

## Reset a password by email

`Suite` checks that an unknown email receives the generic HTTP 200 response and that an invalid code is rejected. To test a successful reset, use a disposable account and a test mailbox you control. Configure the backend to send email before running these requests.

1. Set `BRUNO_RESET_EMAIL` and run the first request in the `Mail` folder.
2. Retrieve the code from the mailbox, set `BRUNO_RESET_CODE` and `BRUNO_RESET_NEW_PASSWORD`, and run the second request within 10 minutes. Then sign in with the new password and verify that an earlier bearer token returns 401.
