<script lang="ts">
  import type { Snippet } from 'svelte';
  import { toolFor } from '../config/tools';
  import ToolPageCopy from './ToolPageCopy.svelte';

  interface Props {
    /** The tool itself, between the title row and "How it works". */
    children: Snippet;
  }

  const { children }: Props = $props();

  const panels = [
    {
      title: 'Removed, not covered',
      body: "The parts you black out are erased from the page for good, not just hidden under a rectangle. There's nothing left to copy or recover.",
    },
    {
      title: 'Stays on your device',
      body: 'Your PDF is redacted right in your browser and never sent anywhere. You can check for yourself that nothing leaves your device, and it works offline too, with no account and no tracking.',
    },
    {
      title: "Finds what's hidden",
      body: "Before you start, blakstrip points out the hidden things in your file, like the author's name, comments, and attachments, and clears them out too.",
    },
    {
      title: 'Proof, not promises',
      body: "When you're done, blakstrip checks the finished file and shows you anything that could still be read, so you download knowing it's clean.",
    },
  ];
</script>

<ToolPageCopy
  name={toolFor('/pdf-redact').name}
  intro="Leave nothing behind. What you black out is removed from the file, not just covered with a box."
  howHeading="How it works"
  {panels}
>
  {@render children()}
</ToolPageCopy>
