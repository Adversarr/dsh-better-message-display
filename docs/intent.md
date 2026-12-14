# When to use a richer reply

Start with the answer in ordinary Markdown. Add a block when it helps someone see a relationship, check a claim or try a change.

For example, a queue grows when arrivals outpace the workers. A sentence may be enough. Use a chart to compare measured wait times, a diagram to trace requests through the workers, or a [queue simulator](../examples/generative-ui.md) to let the reader change the arrival rate. Keep the conclusion in the text so it survives copying, exporting or disabling the plugin.

## Boundaries

Better Message Display adds renderers to DSH Web. DSH keeps the original Markdown. With the plugin disabled, the fences remain readable as code.

The reader decides whether to run HTML, open a workspace file or use a suggested follow-up. The plugin never sends a prompt or applies an edit. [HTML previews](generative-ui.md) are for single-document demonstrations. Hosting applications, building multi-file projects and maintaining a library of saved widgets are outside the plugin’s scope.

See the [examples](../examples/README.md) for complete replies and [components](components.md) for the supported syntax.
