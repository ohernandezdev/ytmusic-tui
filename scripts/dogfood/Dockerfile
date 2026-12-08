# The dogfood machine: Ubuntu 24.04, an unprivileged user, no sudo (nor su, pkexec, doas), and no
# mpv, ffmpeg, yt-dlp, ytm or ytm skill. SCENARIO=a: Node 24 from nodejs.org's tarball in ~/.local
# (a developer machine). SCENARIO=b: Node 24 from NodeSource, installed by root, so `npm i -g`
# hits EACCES. PulseAudio with a null sink stands in for a desktop's sound server (mpv decodes for
# real, nothing is heard). Fake browser profiles are canaries: nothing on the default install may open them.
FROM ubuntu:24.04
ARG SCENARIO=a
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git xz-utils procps inotify-tools pulseaudio \
 && if [ "$SCENARIO" = b ]; then curl -fsSL https://deb.nodesource.com/setup_24.x | bash - \
      && apt-get install -y --no-install-recommends nodejs; fi \
 && apt-get clean && rm -rf /var/lib/apt/lists/* /var/cache/apt/* \
 && rm -f /usr/bin/sudo /usr/bin/su /bin/su /usr/bin/pkexec /usr/bin/doas \
 && (userdel -r ubuntu 2>/dev/null || true) \
 && useradd -m -u 1000 -s /bin/bash dev
USER dev
WORKDIR /home/dev
ENV PATH=/home/dev/.local/bin:/usr/local/bin:/usr/bin:/bin LANG=C.UTF-8 SHELL=/bin/bash
COPY --chown=dev:dev setup-user.sh /tmp/setup-user.sh
RUN /tmp/setup-user.sh "$SCENARIO" && rm /tmp/setup-user.sh
