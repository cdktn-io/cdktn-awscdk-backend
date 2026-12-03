# Packages the upstream signed LTS RPM the way TerraConstructs/aws-emulator-docker does (signature check, rpm -i).
# No source build, no patch. build-image.sh downloads the RPM on the host and checks its sha256 first (the colima
# VM may have no DNS), then this checks the signature against the AWS key only.
ARG BASE_IMAGE=public.ecr.aws/amazonlinux/amazonlinux:2023-minimal
FROM ${BASE_IMAGE}
ARG RPM_SIGNER_FINGERPRINT
USER root
COPY aws-emulator-signing-key.asc /keys/key.asc
COPY aws-emulator.rpm /tmp/aws-emulator.rpm
# A base that already carries an aws-emulator package (the local fallback base) has it removed first.
RUN set -eu; \
    rpm -q aws-emulator >/dev/null 2>&1 && rpm -e aws-emulator; \
    rpm -e --allmatches gpg-pubkey >/dev/null 2>&1 || true; \
    rpmkeys --import /keys/key.asc; \
    test "$(rpm -q gpg-pubkey | wc -l)" -eq 1; \
    rpm -q gpg-pubkey --qf '%{VERSION}\n' | grep -qx "$(echo "${RPM_SIGNER_FINGERPRINT}" | tail -c 9 | tr 'A-F' 'a-f')"; \
    rpmkeys --checksig /tmp/aws-emulator.rpm | tee /dev/stderr | grep -Eq ': (digests )?signatures OK$'; \
    rpm -i /tmp/aws-emulator.rpm && rm /tmp/aws-emulator.rpm; \
    mkdir -p /home/emulator && chown 1000 /home/emulator; \
    aws-emulator --version
USER 1000
ENV HOME=/home/emulator
EXPOSE 9297
ENTRYPOINT ["aws-emulator", "-b", "0.0.0.0"]
