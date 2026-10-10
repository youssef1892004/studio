import { redirect } from 'next/navigation';

export default function NewProjectRedirect() {
    redirect('/projects?new=true');
}
