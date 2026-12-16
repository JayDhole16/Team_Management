import {
  PROJECT_REQUEST_DESCRIPTION_MAX,
  PROJECT_REQUEST_TITLE_MAX,
  ProjectRequestBodySchema,
} from '@lk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { CLIENT_REQUESTS_KEY, sendProjectRequest } from '../../api/clients';
import { Button, Card, ErrorBox, Field, PageHeader, TextAreaField } from '../../components/ui';
import { useToasts } from '../../components/Toasts';

/** Phase 19: a client tells the owner about a project. The owner accepts or declines it. */
export function NewRequestPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toasts = useToasts();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const send = useMutation({
    mutationFn: sendProjectRequest,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...CLIENT_REQUESTS_KEY] });
      toasts.show({
        title: 'Request sent',
        body: 'The owner of Leaders Key will answer it here.',
        tone: 'info',
        sticky: false,
      });
      void navigate('/client');
    },
  });
  const titleOk = ProjectRequestBodySchema.shape.title.safeParse(title).success;
  const descriptionOk = ProjectRequestBodySchema.shape.description.safeParse(description).success;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!titleOk || !descriptionOk) {
      setShowErrors(true);
      return;
    }
    send.mutate({ title: title.trim(), description: description.trim() });
  }

  return (
    <div className="space-y-4">
      <PageHeader title="New project request" />
      <Card>
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <Field
            label="Project name"
            maxLength={PROJECT_REQUEST_TITLE_MAX}
            placeholder="e.g. New company website"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            error={
              showErrors && !titleOk ? 'Give the project a name (3 to 120 characters).' : undefined
            }
          />
          <TextAreaField
            label="What do you need?"
            rows={8}
            maxLength={PROJECT_REQUEST_DESCRIPTION_MAX}
            placeholder="What it is for, what it should do, any deadline or budget."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            hint={`${description.trim().length} / ${PROJECT_REQUEST_DESCRIPTION_MAX} characters`}
            error={
              showErrors && !descriptionOk
                ? 'Describe the project in at least 10 characters.'
                : undefined
            }
          />
          <ErrorBox error={send.error} />
          <Button type="submit" className="w-full" loading={send.isPending}>
            Send request
          </Button>
        </form>
      </Card>
    </div>
  );
}
