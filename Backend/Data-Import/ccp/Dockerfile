FROM python:3.11-slim

WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

RUN mkdir -p /shared && chmod 777 /shared
COPY . .
RUN pip install --no-cache-dir -r requirements.txt

ENV OVIS_PREPROCESSOR_URL="http://ovis-backend-mongodb-data-preprocessing:9000/omock"
ENV OVIS_OMOCK_FILE="/input/omock.json"
ENV FHIR_SERVER_URL="http://bridgehead-ccp-blaze:8080/fhir"
ENV FHIR_USERNAME=""
ENV FHIR_PASSWORD=""
ENV ICD10_FILTER=""

CMD ["sh", "./entrypoint.sh"]
