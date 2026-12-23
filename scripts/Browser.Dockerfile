FROM public.ecr.aws/docker/library/debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
RUN --mount=type=bind,target=/tools \
    /tools/node /tools/playwright-core/cli.js install-deps chromium firefox webkit \
    && rm -rf /var/lib/apt/lists/*
USER 65532:65532
WORKDIR /shop
ENV HOME=/tmp PLAYWRIGHT_BROWSERS_PATH=/browsers JAVA_HOME=/opt/java DYNAMO_LOCAL=/db CI=1
ENTRYPOINT ["/usr/local/bin/node","scripts/local.cjs","node_modules/@playwright/test/cli.js","test"]
