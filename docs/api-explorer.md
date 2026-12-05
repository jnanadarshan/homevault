# OpenAPI explorer

A browsable view of [openapi.yaml](openapi.yaml). Requests can't be sent from
this page, because the API runs on your own HomeVault server. For explanations
and examples, see the [API reference](API.md).

<link rel="stylesheet" href="../assets/swagger-ui/swagger-ui.css">
<div id="swagger-ui" class="hv-swagger"></div>
<script src="../assets/swagger-ui/swagger-ui-bundle.js"></script>
<script>
  SwaggerUIBundle({
    url: "../openapi.yaml",
    dom_id: "#swagger-ui",
    supportedSubmitMethods: [], // the spec points at your own server, so no "Try it out"
    validatorUrl: null
  });
</script>
