FROM node:20-alpine

WORKDIR /app

RUN apk add --no-cache age python3
RUN mkdir -p /shared && chmod 777 /shared
COPY . .
COPY --from=import_common /sourceFiles.mjs /import-common/sourceFiles.mjs
RUN if [ -f package.json ]; then npm install; fi

ENV OVIS_PREPROCESSOR_URL="http://ovis-backend-mongodb-data-preprocessing:9000/omock"
ENV OVIS_OMOCK_FILE="/input/omock.json"

CMD ["sh", "/app/import.sh"]
