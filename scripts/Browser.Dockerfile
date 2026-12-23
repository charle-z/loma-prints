FROM public.ecr.aws/docker/library/ubuntu:26.04@sha256:a8417def3fc37c2d8cf513fe69ef871d415a45a27847779fae461c5047710edd
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    libc-bin libc-gconv-modules-extra libc6 login.defs passwd \
    fonts-liberation libatomic1 libasound2t64 libcups2t64 libgbm1 libgtk-3-0t64 libgtk-4-1 libnss3 libx11-xcb1 \
    libavif16 libenchant-2-2 libevent-2.1-7t64 libflite1 libgles2 libgstreamer-gl1.0-0 \
    libgstreamer-plugins-bad1.0-0 libharfbuzz-icu0 libhyphen0 libmanette-0.2-0 libopus0 \
    libsecret-1-0 libvpx12 libwayland-server0 libwebpdemux2 libwebpmux3 libwoff1 libx264-165 libxslt1.1 \
    && rm -f /usr/bin/pebble \
    && rm -rf /var/lib/apt/lists/*
USER 65532:65532
WORKDIR /shop
ENV HOME=/tmp PLAYWRIGHT_BROWSERS_PATH=/browsers JAVA_HOME=/opt/java DYNAMO_LOCAL=/db CI=1
ENTRYPOINT ["/usr/local/bin/node","scripts/local.cjs","node_modules/@playwright/test/cli.js","test"]
