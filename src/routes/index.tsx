import { createFileRoute } from '@tanstack/react-router'
import { pageHead } from '@/components/page-head'
import { Landing } from '@/components/landing/landing'

export const Route = createFileRoute('/')({
  head: () => pageHead('Footprint AI — The future, built together', 'Put engineering files in one workspace, ask questions with cited sources, and see where they disagree. Built for robotics and hardware teams.'),
  component: Landing,
})
