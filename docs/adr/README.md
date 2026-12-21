# Architecture decision records

Decisions for web-shell under the Frontend Architecture Constitution 1.0 ([assessment](../architecture/constitution-assessment.md)). One file per decision; a superseded ADR stays, marked superseded.

| ADR | Decision |
|---|---|
| [0001](0001-shell-has-a-thin-domain.md) | The shell has a thin domain layer |
| [0002](0002-no-tanstack-query-or-zustand-in-the-shell.md) | No TanStack Query or Zustand in the shell |
| [0003](0003-sdk-platformprovider-is-the-telemetry-provider.md) | The SDK's PlatformProvider is the TelemetryProvider |
| [0004](0004-runtime-config-schema-is-the-sdks.md) | The runtime config schema is the platform SDK's |
| [0005](0005-sdk-i18n-is-the-localisation-framework.md) | The SDK's /i18n is the localisation framework |
| [0006](0006-shell-local-ui-until-platform-design-system.md) | Shell-local UI components until platform-design-system exists |
| [0007](0007-nginx-image-until-cloudfront.md) | The nginx image until CloudFront + S3 |
| [0008](0008-tests-at-the-repository-root.md) | Tests stay in test/ at the repository root |
| [0009](0009-shell-metrics-behind-a-domain-contract.md) | The shell's metrics are a domain contract implemented in infrastructure/telemetry/ |
