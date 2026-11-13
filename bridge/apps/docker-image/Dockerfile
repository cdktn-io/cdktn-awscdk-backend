# Fixture for probes-dockerassets.ts: synthesized only (never built by the probes). Two stages for the build-target case.
FROM public.ecr.aws/docker/library/alpine:3.20 AS base
ARG GREETING=hello
RUN echo "$GREETING" > /greeting

FROM base AS runtime
CMD ["cat", "/greeting"]
