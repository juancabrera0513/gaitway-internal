import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";

function ParticipantsPage() {
  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Management</p>
          <h2>Participants</h2>
        </div>

        <Button>Add Participant</Button>
      </div>

      <Card>
        <p className="muted">
          Participant records will include client ID, name, age, zip code,
          program, PIN/code, guardian info, emergency contact, and documents.
        </p>
      </Card>
    </div>
  );
}

export default ParticipantsPage;