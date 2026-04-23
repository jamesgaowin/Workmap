import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

export function InviteRoutePage() {
  const navigate = useNavigate();
  const { token } = useParams<{ token: string }>();

  useEffect(() => {
    const t = (token ?? '').trim();
    if (!t) {
      navigate('/handle-invitations', { replace: true });
      return;
    }
    navigate(`/handle-invitations?token=${encodeURIComponent(t)}`, { replace: true });
  }, [navigate, token]);

  return null;
}
