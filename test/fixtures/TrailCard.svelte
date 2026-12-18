<script>
  let { variant, children } = $props();
</script>

<article data-variant={variant}>{@render children?.()}</article>
